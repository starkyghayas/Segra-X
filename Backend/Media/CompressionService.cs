using Serilog;
using Segra.Backend.App;
using Segra.Backend.Core;
using Segra.Backend.Platform;
using Segra.Backend.Shared;
using Segra.Backend.Core.Models;

namespace Segra.Backend.Media
{
    internal static class CompressionService
    {
        // Compresses the video to a temp file capped at maxSizeMb and puts it on the clipboard.
        // The original file is never touched.
        public static async Task CopyCompressedToClipboard(string filePath, int maxSizeMb)
        {
            using var work = BackgroundWork.Begin();
            int processId = Guid.NewGuid().GetHashCode();

            try
            {
                if (!File.Exists(filePath))
                {
                    Log.Error($"File not found for clipboard compression: {filePath}");
                    await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = -1, status = "error", message = "File not found" });
                    return;
                }

                long maxBytes = (long)maxSizeMb * 1024 * 1024;
                if (new FileInfo(filePath).Length <= maxBytes)
                {
                    Log.Information($"File already under {maxSizeMb}MB, copying original to clipboard: {filePath}");
                    PlatformServices.Dialogs.CopyFileToClipboard(filePath);
                    await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = 100, status = "done" });
                    return;
                }

                string clipboardDir = PathUtils.Combine(FolderNames.CacheFolder, "clipboard");
                Directory.CreateDirectory(clipboardDir);
                foreach (string oldFile in Directory.GetFiles(clipboardDir))
                {
                    try { File.Delete(oldFile); } catch { }
                }

                TimeSpan durationTs = await FFmpegService.GetVideoDuration(filePath);
                double duration = durationTs.TotalSeconds;
                if (duration <= 0)
                {
                    Log.Error($"Could not determine duration for clipboard compression: {filePath}");
                    await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = -1, status = "error", message = "Could not read video duration" });
                    return;
                }

                string outputPath = PathUtils.Combine(clipboardDir, $"{Path.GetFileNameWithoutExtension(filePath)}.mp4");
                await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = 0, status = "compressing" });
                Log.Information($"Compressing for clipboard (max {maxSizeMb}MB): {filePath}");

                // Aim below the cap so container overhead doesn't push it over, retry lower on overshoot
                double targetBytes = maxBytes * 0.95;
                int audioKbps = 128;
                int videoKbps = (int)(targetBytes * 8 / duration / 1000) - audioKbps;
                if (videoKbps < 300)
                {
                    audioKbps = 64;
                    videoKbps = (int)(targetBytes * 8 / duration / 1000) - audioKbps;
                }
                videoKbps = Math.Max(100, videoKbps);

                bool success = false;
                for (int attempt = 1; attempt <= 3 && !success; attempt++)
                {
                    int maxHeight = videoKbps < 500 ? 480 : videoKbps < 1500 ? 720 : 1080;
                    string arguments = $"-y -i \"{filePath}\" -map 0:v:0 -map 0:a:0? " +
                        $"-vf \"scale=-2:'min({maxHeight},ih)'\" " +
                        $"-c:v libx264 -preset veryfast -b:v {videoKbps}k -maxrate {videoKbps}k -bufsize {videoKbps * 2}k " +
                        $"-c:a aac -b:a {audioKbps}k -movflags +faststart \"{outputPath}\"";

                    await FFmpegService.RunWithProgress(processId, arguments, duration, (progress) =>
                    {
                        _ = MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = (int)(progress * 100), status = "compressing" });
                    });

                    if (!File.Exists(outputPath))
                    {
                        Log.Error($"Clipboard compression failed for: {filePath}");
                        await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = -1, status = "error", message = "Compression failed" });
                        return;
                    }

                    long actualBytes = new FileInfo(outputPath).Length;
                    Log.Information($"Clipboard compression attempt {attempt}: {actualBytes / 1024 / 1024.0:F1}MB (max {maxSizeMb}MB) at {videoKbps}kbps");

                    if (actualBytes <= maxBytes)
                    {
                        success = true;
                    }
                    else
                    {
                        videoKbps = Math.Max(100, (int)(videoKbps * ((double)maxBytes / actualBytes) * 0.9));
                    }
                }

                if (!success)
                {
                    try { File.Delete(outputPath); } catch { }
                    await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = -1, status = "error", message = $"Could not compress under {maxSizeMb}MB" });
                    return;
                }

                PlatformServices.Dialogs.CopyFileToClipboard(outputPath);
                await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = 100, status = "done" });
            }
            catch (Exception ex)
            {
                Log.Error(ex, $"Error compressing video for clipboard: {filePath}");
                await MessageService.SendFrontendMessage("ClipboardCompressionProgress", new { filePath, progress = -1, status = "error", message = ex.Message });
            }
        }

        public static async Task CompressVideo(Content originalContent)
        {
            using var work = BackgroundWork.Begin();
            int processId = Guid.NewGuid().GetHashCode();
            string filePath = originalContent.FilePath;

            try
            {
                if (!File.Exists(filePath))
                {
                    Log.Error($"File not found for compression: {filePath}");
                    return;
                }

                long originalSize = new FileInfo(filePath).Length;
                string directory = PathUtils.Normalize(Path.GetDirectoryName(filePath)!);
                string fileName = Path.GetFileNameWithoutExtension(filePath);
                bool lossless = Settings.Instance.CompressionMode == "lossless";
                string sourceExtension = Path.GetExtension(filePath);
                string outputExtension = lossless
                    ? ".mkv"
                    : sourceExtension.Equals(".mp4", StringComparison.OrdinalIgnoreCase)
                      || sourceExtension.Equals(".mkv", StringComparison.OrdinalIgnoreCase)
                        ? sourceExtension
                        : ".mkv";
                string tempOutputPath = PathUtils.Combine(directory, $"{fileName}_temp_compressed{outputExtension}");

                TimeSpan durationTs = await FFmpegService.GetVideoDuration(filePath);
                double? duration = durationTs.TotalSeconds > 0 ? durationTs.TotalSeconds : null;

                Log.Information($"Starting compression for: {filePath} (Original size: {originalSize / 1024 / 1024}MB)");
                await MessageService.SendFrontendMessage("CompressionProgress", new { filePath, progress = 0, status = "compressing" });

                List<string>? audioTrackNames = originalContent.AudioTrackNames;
                string trackTitleArgs = audioTrackNames != null
                    ? string.Join(" ", audioTrackNames.Select((name, i) => $"-metadata:s:a:{i} title=\"{name}\"")) + " "
                    : string.Empty;

                try
                {
                    Action<double> progressCallback = (progress) =>
                    {
                        _ = MessageService.SendFrontendMessage("CompressionProgress", new { filePath, progress = (int)(progress * 100), status = "compressing" });
                    };

                    if (lossless)
                    {
                        string arguments = $"-y -i \"{filePath}\" -map 0:v:0 -map 0:a? -map_metadata 0 -map_chapters 0 " +
                            $"-c:v ffv1 -level 3 -coder 1 -context 1 -slicecrc 1 -c:a copy {trackTitleArgs}-f matroska \"{tempOutputPath}\"";
                        await FFmpegService.RunWithProgress(processId, arguments, duration, progressCallback);
                    }
                    else
                    {
                        await CompressHighEfficiency(filePath, tempOutputPath, outputExtension, trackTitleArgs, processId, duration, progressCallback);
                    }
                }
                catch
                {
                    try { File.Delete(tempOutputPath); } catch { }
                    throw;
                }

                if (!File.Exists(tempOutputPath))
                {
                    Log.Error($"Compression failed for: {filePath}");
                    await MessageService.SendFrontendMessage("CompressionProgress", new { filePath, progress = -1, status = "error", message = "Compression failed" });
                    return;
                }

                long compressedSize = new FileInfo(tempOutputPath).Length;
                Log.Information($"Compression complete. Original: {originalSize / 1024 / 1024}MB, Compressed: {compressedSize / 1024 / 1024}MB");

                if (compressedSize >= originalSize)
                {
                    Log.Information($"Compressed file is not smaller than original, keeping original");
                    File.Delete(tempOutputPath);
                    await MessageService.SendFrontendMessage("CompressionProgress", new { filePath, progress = 100, status = "skipped", message = "Compressed file was not smaller" });
                    return;
                }

                Content.ContentType contentType = originalContent.Type;
                string? game = originalContent.Game;

                bool removeOriginal = Settings.Instance.RemoveOriginalAfterCompression;
                if (removeOriginal)
                {
                    // Delete first so the compressed file can take over the original name and its
                    // thumbnail/waveform/metadata aren't removed right after being written.
                    await Task.Delay(500);
                    // The compressed video takes over the webcam layer
                    await ContentService.DeleteContent(filePath, contentType, originalContent.Id, false, keepWebcam: true);
                }

                string finalPath = GetAvailablePath(directory, fileName, outputExtension);
                File.Move(tempOutputPath, finalPath);
                Log.Information(removeOriginal
                    ? $"Replaced original with compressed file: {finalPath}"
                    : $"Saved compressed file as: {finalPath}");

                string? compressedId = await ContentService.CreateMetadataFile(finalPath, contentType, game ?? "Unknown", originalContent.Bookmarks, originalContent.Title, originalContent.CreatedAt, originalContent.IgdbId, originalContent.IsImported, audioTrackNames, originalContent.AudioTrackTypes, compressed: true, gameExePath: originalContent.GameExePath, webcam: removeOriginal ? originalContent.Webcam : null, matches: originalContent.Matches);
                await ContentService.CreateThumbnail(finalPath, contentType, compressedId);
                await ContentService.CreateWaveformFile(finalPath, contentType, compressedId);

                await MessageService.SendFrontendMessage("CompressionProgress", new { filePath, progress = 100, status = "done" });
                await SettingsService.LoadContentFromFolderIntoState();
            }
            catch (Exception ex)
            {
                Log.Error(ex, $"Error compressing video: {filePath}");
                await MessageService.SendFrontendMessage("CompressionProgress", new { filePath, progress = -1, status = "error", message = ex.Message });
            }
        }

        private sealed record EncoderAttempt(string Name, string VideoArgs, string InputArgs = "", string FilterArgs = "");

        private static async Task CompressHighEfficiency(
            string inputPath,
            string outputPath,
            string outputExtension,
            string trackTitleArgs,
            int processId,
            double? duration,
            Action<double> progressCallback)
        {
            Exception? lastError = null;
            foreach (var attempt in GetHighEfficiencyAttempts())
            {
                try
                {
                    if (File.Exists(outputPath))
                        File.Delete(outputPath);

                    string containerArgs = outputExtension.Equals(".mp4", StringComparison.OrdinalIgnoreCase)
                        ? "-movflags +faststart "
                        : string.Empty;
                    string arguments = $"-y {attempt.InputArgs}-i \"{inputPath}\" -map 0:v:0 -map 0:a? -map_metadata 0 -map_chapters 0 " +
                        $"{attempt.FilterArgs}{attempt.VideoArgs} -c:a copy {trackTitleArgs}{containerArgs}\"{outputPath}\"";

                    Log.Information("Compressing with {Encoder}: {InputPath}", attempt.Name, inputPath);
                    await FFmpegService.RunWithProgress(processId, arguments, duration, progressCallback);
                    if (!File.Exists(outputPath))
                        throw new InvalidOperationException($"{attempt.Name} did not create an output file.");

                    return;
                }
                catch (Exception ex)
                {
                    lastError = ex;
                    try { if (File.Exists(outputPath)) File.Delete(outputPath); } catch { }
                    Log.Warning(ex, "Compression with {Encoder} failed; trying the next available encoder", attempt.Name);
                }
            }

            throw new InvalidOperationException("No compatible high-efficiency video encoder is available.", lastError);
        }

        private static List<EncoderAttempt> GetHighEfficiencyAttempts()
        {
            const string targetRate = "-b:v 10M -maxrate 10M -bufsize 20M ";
            var attempts = new List<EncoderAttempt>();
            int cpuEncoderThreads = Math.Clamp(Environment.ProcessorCount / 2, 1, 4);

            // Try the detected vendor first, then other common FFmpeg hardware backends. This
            // supports systems with a secondary encode-capable GPU (for example, an Intel iGPU
            // alongside an NVIDIA card) and does not depend on the separate clip-encoder setting.
            var vendorOrder = new[]
            {
                GeneralUtils.DetectGpuVendor(),
                GeneralUtils.GpuVendor.Nvidia,
                GeneralUtils.GpuVendor.AMD,
                GeneralUtils.GpuVendor.Intel
            }.Distinct();

            foreach (var vendor in vendorOrder)
            {
                switch (vendor)
                {
                    case GeneralUtils.GpuVendor.Nvidia:
                        attempts.Add(new("NVIDIA AV1", $"-c:v av1_nvenc -preset p5 -rc vbr {targetRate}-profile:v main -pix_fmt p010le "));
                        attempts.Add(new("NVIDIA HEVC 10-bit", $"-c:v hevc_nvenc -preset p5 -rc vbr {targetRate}-profile:v main10 -pix_fmt p010le "));
                        attempts.Add(new("NVIDIA H.264", $"-c:v h264_nvenc -preset p5 -rc vbr {targetRate}-pix_fmt nv12 "));
                        break;
                    case GeneralUtils.GpuVendor.AMD:
                        attempts.Add(new("AMD AV1", $"-c:v av1_amf -usage transcoding -quality quality -rc vbr_peak {targetRate}-profile:v main -pix_fmt p010le "));
                        attempts.Add(new("AMD HEVC 10-bit", $"-c:v hevc_amf -usage transcoding -quality quality -rc vbr_peak {targetRate}-profile:v main10 -pix_fmt p010le "));
                        attempts.Add(new("AMD H.264", $"-c:v h264_amf -usage transcoding -quality quality -rc vbr_peak {targetRate}-pix_fmt nv12 "));
                        break;
                    case GeneralUtils.GpuVendor.Intel:
                        attempts.Add(new("Intel AV1", $"-c:v av1_qsv -preset medium {targetRate}-profile:v main -pix_fmt p010le "));
                        attempts.Add(new("Intel HEVC 10-bit", $"-c:v hevc_qsv -preset medium {targetRate}-profile:v main10 -pix_fmt p010le "));
                        attempts.Add(new("Intel H.264", $"-c:v h264_qsv -preset medium {targetRate}-pix_fmt nv12 "));
                        break;
                }
            }

#if !WINDOWS
            if (OperatingSystem.IsLinux())
            {
                foreach (string renderNode in FindVaapiRenderNodes())
                {
                    string inputArgs = $"-vaapi_device \"{renderNode}\" ";
                    string filterArgs = "-vf \"format=p010le,hwupload\" ";
                    string deviceLabel = Path.GetFileName(renderNode);
                    attempts.Add(new($"VAAPI AV1 ({deviceLabel})", $"-c:v av1_vaapi -rc_mode VBR {targetRate}-profile:v main ", inputArgs, filterArgs));
                    attempts.Add(new($"VAAPI HEVC 10-bit ({deviceLabel})", $"-c:v hevc_vaapi -rc_mode VBR {targetRate}-profile:v main10 ", inputArgs, filterArgs));
                    attempts.Add(new($"VAAPI H.264 ({deviceLabel})", $"-c:v h264_vaapi -rc_mode VBR {targetRate}", inputArgs, "-vf \"format=nv12,hwupload\" "));
                }
            }
#endif

            // Windows Media Foundation and Apple VideoToolbox expose driver-backed encoders
            // through FFmpeg without tying selection to a single detected GPU vendor.
            if (OperatingSystem.IsWindows())
            {
                attempts.Add(new("Media Foundation AV1", $"-c:v av1_mf -hw_encoding 1 {targetRate}-pix_fmt nv12 "));
                attempts.Add(new("Media Foundation HEVC", $"-c:v hevc_mf -hw_encoding 1 {targetRate}-pix_fmt nv12 "));
                attempts.Add(new("Media Foundation H.264", $"-c:v h264_mf -hw_encoding 1 {targetRate}-pix_fmt nv12 "));
            }
            else if (OperatingSystem.IsMacOS())
            {
                attempts.Add(new("VideoToolbox HEVC 10-bit", $"-c:v hevc_videotoolbox {targetRate}-profile:v main10 -pix_fmt p010le "));
                attempts.Add(new("VideoToolbox H.264", $"-c:v h264_videotoolbox {targetRate}-pix_fmt nv12 "));
            }

            // FFmpeg can use SVT-AV1 in software when that library is present. Fall back to x265,
            // then H.264, so the action still works when no installed GPU/driver/FFmpeg build
            // exposes a usable hardware encoder.
            attempts.Add(new("SVT-AV1 software", $"-c:v libsvtav1 -preset 8 -threads:v {cpuEncoderThreads} {targetRate}-pix_fmt yuv420p10le "));
            attempts.Add(new("x265 software 10-bit", $"-c:v libx265 -preset medium -threads:v {cpuEncoderThreads} {targetRate}-pix_fmt yuv420p10le "));
            attempts.Add(new("x264 software", $"-c:v libx264 -preset veryfast -threads:v {cpuEncoderThreads} {targetRate}-pix_fmt yuv420p "));
            return attempts;
        }

#if !WINDOWS
        private static string[] FindVaapiRenderNodes()
        {
            try
            {
                if (!Directory.Exists("/dev/dri"))
                    return Array.Empty<string>();
                return Directory.GetFiles("/dev/dri", "renderD*")
                    .OrderBy(path => path, StringComparer.Ordinal)
                    .ToArray();
            }
            catch (Exception ex)
            {
                Log.Debug(ex, "Could not find a VAAPI render node for compression");
                return Array.Empty<string>();
            }
        }
#endif

        // Keeps the original name when it's free, otherwise appends " (1)", " (2)", ...
        private static string GetAvailablePath(string directory, string fileName, string extension)
        {
            string candidate = PathUtils.Combine(directory, $"{fileName}{extension}");
            int counter = 1;
            while (File.Exists(candidate))
            {
                candidate = PathUtils.Combine(directory, $"{fileName} ({counter}){extension}");
                counter++;
            }
            return candidate;
        }
    }
}
