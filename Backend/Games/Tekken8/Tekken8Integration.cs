using ObsKit.NET.Sources;
using Segra.Backend.Core.Models;
using Segra.Backend.Recorder;
using System.Text.RegularExpressions;
using Serilog;

namespace Segra.Backend.Games.Tekken8
{
    /// <summary>
    /// Detects Tekken 8 highlights from the visible English HUD. Tekken does not expose
    /// NVIDIA Highlights events to Segra, so this integration uses small OCR crops instead.
    /// </summary>
    internal sealed class Tekken8Integration : OcrIntegration
    {
        private static readonly CropRegion MainHudRegion = new(0.36, 0.32, 0.28, 0.38);
        private static readonly CropRegion LeftComboRegion = new(0.16, 0.30, 0.26, 0.30);
        private static readonly CropRegion RightComboRegion = new(0.58, 0.30, 0.26, 0.30);

        private const int MinimumComboHits = 8;
        private static readonly TimeSpan ComboResetDelay = TimeSpan.FromSeconds(2);
        private static readonly TimeSpan BookmarkCooldown = TimeSpan.FromSeconds(3);
        private static readonly TimeSpan ReplaySaveCooldown = TimeSpan.FromSeconds(30);

        private DateTime _lastComboSeenUtc = DateTime.MinValue;
        private DateTime _lastBookmarkUtc = DateTime.MinValue;
        private DateTime _lastReplaySaveUtc = DateTime.MinValue;
        private bool _comboHighlightRecorded;

        protected override OcrConfig GetConfig() => new()
        {
            LogPrefix = "Tekken 8",
            CropRegion = MainHudRegion,
            Keywords = [],
            Threshold = 0,
            ReferenceHeight = 1080,
            PollIntervalMs = 750,
            TimeCompensation = TimeSpan.FromMilliseconds(500)
        };

        protected override void ProcessText(string text)
        {
            DetectHudMoment(text);
            TrackComboText(text);
        }

        protected override async Task OnPoll(GameCapture source)
        {
            // Combo text can appear beside either fighter, so read only those two small HUD regions.
            var left = await Recognize(source, LeftComboRegion, 0, localContrast: true).ConfigureAwait(false);
            var right = await Recognize(source, RightComboRegion, 0, localContrast: true).ConfigureAwait(false);

            TrackComboText(left?.Text);
            TrackComboText(right?.Text);

            if (DateTime.UtcNow - _lastComboSeenUtc > ComboResetDelay)
                _comboHighlightRecorded = false;
        }

        private void DetectHudMoment(string? text)
        {
            if (string.IsNullOrWhiteSpace(text))
                return;

            string normalized = Regex.Replace(text.ToUpperInvariant(), "[^A-Z0-9]+", " ").Trim();
            string? moment = null;

            if (Regex.IsMatch(normalized, @"\bPERFECT\b"))
                moment = "Perfect finish";
            else if (Regex.IsMatch(normalized, @"\bK\s*O\b"))
                moment = "K.O.";
            else if (Regex.IsMatch(normalized, @"\bCOUNTER(?:\s*HIT)?\b"))
                moment = "Counter hit";
            else if (Regex.IsMatch(normalized, @"\bPUNISH\b"))
                moment = "Punish";

            if (moment != null)
                RecordMoment(moment);
        }

        private void TrackComboText(string? text)
        {
            if (string.IsNullOrWhiteSpace(text))
                return;

            int hits = ComboHits(text);
            if (hits <= 0)
                return;

            _lastComboSeenUtc = DateTime.UtcNow;
            if (hits >= MinimumComboHits && !_comboHighlightRecorded)
            {
                _comboHighlightRecorded = true;
                RecordMoment($"Long combo ({hits} hits)");
            }
        }

        private static int ComboHits(string text)
        {
            // Tekken's HUD normally reads "8 Hit Combo"; allow the count after "Combo" as well
            // to tolerate OCR ordering differences between resolutions.
            var match = Regex.Match(text, @"(?<!\d)(?<count>\d{1,2})\s*HITS?\s*COMBO\b", RegexOptions.IgnoreCase);
            if (!match.Success)
                match = Regex.Match(text, @"\bCOMBO\s*(?<count>\d{1,2})\b", RegexOptions.IgnoreCase);

            return match.Success && int.TryParse(match.Groups["count"].Value, out int count) ? count : 0;
        }

        private void RecordMoment(string moment)
        {
            var now = DateTime.UtcNow;
            if (now - _lastBookmarkUtc < BookmarkCooldown)
                return;

            _lastBookmarkUtc = now;
            bool bookmarked = OBSService.AddAutomaticHighlightBookmark(DateTime.Now);
            if (!bookmarked)
                Log.Debug("[Tekken 8] Detected {Moment}, but no active recording was available for a highlight bookmark", moment);
            else
                Log.Information("[Tekken 8] Highlight moment detected: {Moment}", moment);

            if (!OBSService.CanSaveReplay || now - _lastReplaySaveUtc < ReplaySaveCooldown)
                return;

            _lastReplaySaveUtc = now;
            _ = Task.Run(async () =>
            {
                bool saved = await OBSService.SaveAutomaticReplayBuffer().ConfigureAwait(false);
                if (saved)
                    Log.Information("[Tekken 8] Saved replay buffer for {Moment}", moment);
                else
                    Log.Warning("[Tekken 8] Could not save replay buffer for {Moment}", moment);
            });
        }
    }
}
