using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace DashboardPort.Features.Analytics.RecordInteraction;

internal sealed partial record AdoptionEvent
{
    private static readonly HashSet<string> AllowedActions =
    [
        "set_filters",
        "clear_filters",
        "set_sort",
        "set_page",
        "set_trend_mode",
        "open_trip",
    ];
    private readonly bool? fromSuggestion;

    public required Guid InteractionId { get; init; }
    public required Guid SessionId { get; init; }
    public required string OccurredAt { get; init; }
    public required string TemplateId { get; init; }
    public required string Source { get; init; }
    public required string[] ActionKinds { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? FromSuggestion
    {
        get => fromSuggestion;
        init =>
            fromSuggestion = value
                ?? throw new JsonException("Use a boolean for suggestion attribution.");
    }

    internal AdoptionEvent? Normalize()
    {
        if (
            TemplateId != "bike-share"
            || Source is not ("ui" or "chat")
            || (Source == "ui" && FromSuggestion.HasValue)
            || ActionKinds is not { Length: >= 1 and <= 6 }
            || !ActionKinds.All(AllowedActions.Contains)
            || ActionKinds.Distinct().Count() != ActionKinds.Length
            || NormalizeTimestamp(OccurredAt, requireUtc: true) is not { } timestamp
        )
        {
            return null;
        }
        return this with { OccurredAt = timestamp };
    }

    internal bool SameMetadata(AdoptionEvent other) =>
        SessionId == other.SessionId
        && OccurredAt == other.OccurredAt
        && TemplateId == other.TemplateId
        && Source == other.Source
        && FromSuggestion == other.FromSuggestion
        && ActionKinds.SequenceEqual(other.ActionKinds);

    // Cosmos reports use lexical ranges over the same fixed-width UTC timestamp as the Rust writer.
    internal static string? NormalizeTimestamp(string timestamp, bool requireUtc = false)
    {
        var match = TimestampPattern().Match(timestamp);
        if (!match.Success)
        {
            return null;
        }
        var zone = match.Groups["zone"].Value;
        if (zone == "Z")
        {
            zone = "+00:00";
        }
        if (
            !DateTimeOffset.TryParseExact(
                match.Groups["whole"].Value + zone,
                "yyyy-MM-dd'T'HH:mm:sszzz",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var date
            ) || (requireUtc && date.Offset != TimeSpan.Zero)
        )
        {
            return null;
        }
        return date.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture)
            + "."
            + match.Groups["fraction"].Value.PadRight(9, '0')
            + "Z";
    }

    [GeneratedRegex(
        @"\A(?<whole>[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})(?:\.(?<fraction>[0-9]{1,9}))?(?<zone>Z|[+-][0-9]{2}:[0-9]{2})\z",
        RegexOptions.CultureInvariant
    )]
    private static partial Regex TimestampPattern();
}
