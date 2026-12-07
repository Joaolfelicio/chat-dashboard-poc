using System.Globalization;
using System.Text.RegularExpressions;
using DashboardPort.Data;
using DashboardPort.Features.Dashboard.Query;

namespace DashboardPort.Features.Assistant.Interpret.DashboardActions;

internal static partial class DashboardActionInterpreter
{
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    private const string Numbers = "one|two|three|four|five|six|seven|eight|nine|ten";
    private const string Ordinals =
        "first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth";
    private static readonly string[] NumberNames = Numbers.Split('|');
    private static readonly string[] OrdinalNames = Ordinals.Split('|');

    [GeneratedRegex(
        PromptText.QuotedText
            + """|(?<separator>\s*,?\s+then\s+|;\s*|\s+and\s+(?=(?:please\s+)?(?:sort|order|go\s+to|jump\s+to|next\s+page|previous\s+page|back\s+one\s+page|switch|change|clear|remove|show|filter)\b))""",
        Options
    )]
    private static partial Regex Separators();

    [GeneratedRegex(
        @"^(?:please\s+)?(?:do\s+not|don['’]t|never)\s+(?:clear|reset|sort|order|filter|change|update|switch|apply|remove|drop|open)\b",
        Options
    )]
    private static partial Regex PreserveView();

    [GeneratedRegex(
        @"^(?:please\s+)?(?:clear\s+(?:all\s+)?filters|reset\s+(?:all\s+)?filters|show\s+all\s+trips)$",
        Options
    )]
    private static partial Regex ClearAll();

    [GeneratedRegex(
        @"^(?:please\s+)?(?:(?:go\s+to|jump\s+to|open|show)\s+)?(?:page\s+(?<number>[0-9]+|"
            + Numbers
            + @")|(?:the\s+)?(?<ordinal>"
            + Ordinals
            + @")\s+page)$",
        Options
    )]
    private static partial Regex NumberedPage();

    [GeneratedRegex(
        @"^(?:please\s+)?(?:next\s+page|(?<previous>previous\s+page|prev\s+page|back\s+(?:a|one|1)\s+page))(?:\s+for\s+(?:these|the)\s+results|\s+and\s+keep\s+everything\s+else)?$",
        Options
    )]
    private static partial Regex RelativePage();

    [GeneratedRegex(
        @"^(?:please\s+)?(?:sort(?:\s+trips)?\s+by\s+duration\s+(?<direction>ascending|descending|low\s+to\s+high|high\s+to\s+low)"
            + @"|(?:put|show)\s+(?:the\s+)?(?<direction>shortest|longest)\s+(?:trips|rides)\s+(?:first|at\s+the\s+top)"
            + @"|(?:sort|order|rank)\s+(?:the\s+)?(?:trips|rides)\s+from\s+(?:(?<direction>longest)\s+to\s+shortest|(?<direction>shortest)\s+to\s+longest)"
            + @"|sort\s+by\s+(?<direction>fixture)(?:\s+order)?)$",
        Options
    )]
    private static partial Regex DurationSort();

    [GeneratedRegex(
        @"^(?:please\s+)?(?:switch(?:\s+the\s+trend)?\s+to|use|show|change\s+the\s+trend\s+to)\s+(?:the\s+)?(?<mode>bars?|line)(?:\s+chart)?$",
        Options
    )]
    private static partial Regex Chart();

    [GeneratedRegex(@",?\s+please[.!?]?$", Options)]
    private static partial Regex CourtesySuffix();

    internal static Interpretation Interpret(InterpretRequest input, BikeShareFixture fixture)
    {
        if (input.Dashboard is not { } dashboard)
        {
            return Interpretation.Unsupported(
                "Attach a dashboard from Dashboards to explore trips."
            );
        }
        var query = dashboard.Query;
        var actions = new List<DashboardAction>();
        foreach (var clause in Clauses(input.Message.Trim()))
        {
            var command = CourtesySuffix().Replace(clause.Trim().TrimEnd('.', '!', '?'), "").Trim();
            if (PreserveView().IsMatch(command))
            {
                return Interpretation.Unsupported("I’ll leave the dashboard as it is.");
            }
            if (ClearAll().IsMatch(command))
            {
                query = query with { Filters = new DashboardFilters(), Page = 1 };
                actions.Add(new DashboardAction("clear_filters"));
            }
            else if (NumberedPage().Match(command) is { Success: true } numbered)
            {
                var number = numbered.Groups["number"].Value;
                var page = uint.TryParse(
                    number,
                    NumberStyles.None,
                    CultureInfo.InvariantCulture,
                    out var parsed
                )
                    ? parsed
                    : (uint)(
                        IndexOf(
                            number.Length == 0 ? OrdinalNames : NumberNames,
                            number.Length == 0 ? numbered.Groups["ordinal"].Value : number
                        ) + 1
                    );
                if (page == 0)
                {
                    return Interpretation.Clarify("Enter a page number of one or greater.");
                }
                query = query with { Page = page };
                actions.Add(new DashboardAction("set_page") { Page = page });
            }
            else if (RelativePage().Match(command) is { Success: true } relative)
            {
                var offset = relative.Groups["previous"].Success ? -1 : 1;
                var page = (long)query.Page + offset;
                if (page < 1 || page > uint.MaxValue)
                {
                    return Interpretation.Clarify("Which page number should I open?");
                }
                query = query with { Page = (uint)page };
                actions.Add(new DashboardAction("set_page") { Page = (uint)page });
            }
            else if (DurationSort().Match(command) is { Success: true } order)
            {
                var direction = string.Join(
                    ' ',
                    order
                        .Groups["direction"]
                        .Value.ToLowerInvariant()
                        .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                );
                var sort = direction switch
                {
                    "ascending" or "shortest" or "low to high" => "duration_asc",
                    "fixture" => "fixture",
                    _ => "duration_desc",
                };
                query = query with { Sort = sort, Page = 1 };
                actions.Add(new DashboardAction("set_sort") { Sort = sort });
            }
            else if (Chart().Match(command) is { Success: true } chart)
            {
                var mode = chart
                    .Groups["mode"]
                    .Value.Equals("line", StringComparison.OrdinalIgnoreCase)
                    ? "line"
                    : "bar";
                actions.Add(new DashboardAction("set_trend_mode") { Mode = mode });
            }
            else if (FilterEdit.TryParse(command, query.Filters, fixture) is { } edit)
            {
                query = query with { Filters = edit.Filters, Page = 1 };
                if (query.InvalidReason(fixture) is { } invalid)
                {
                    return Interpretation.Clarify(invalid);
                }
                actions.Add(new DashboardAction("set_filters") { Patch = edit.Patch });
            }
            else
            {
                return Interpretation.Clarify(
                    "Which dashboard change and exact values should I use?"
                );
            }
        }

        return Interpretation.Propose(actions);
    }

    private static IEnumerable<string> Clauses(string message)
    {
        var start = 0;
        foreach (Match match in Separators().Matches(message))
        {
            if (!match.Groups["separator"].Success)
            {
                continue;
            }
            yield return message[start..match.Index];
            start = match.Index + match.Length;
        }
        yield return message[start..];
    }

    private static int IndexOf(string[] values, string value) =>
        Array.FindIndex(values, item => item.Equals(value, StringComparison.OrdinalIgnoreCase));
}
