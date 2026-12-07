using System.Globalization;
using System.Text.RegularExpressions;

using DashboardPort.Data;

namespace DashboardPort.Features.Assistant.Interpret;

internal static partial class FilterInterpreter
{
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    private const string ElectricBike = @"(?:e[-\s]?bikes?|electric\s+(?:bikes?|bicycles?))";

    [GeneratedRegex(@"^(?:and\s+)?(?:show(?:\s+me)?\s+)?(?:(?:just|only)\s+)?(?:the\s+)?"
        + ElectricBike + @"(?:\s+(?:rides?|trips?))?(?:\s+only)?(?:\s+from now on)?(?:,?\s+please)?[.!]?$", Options)]
    private static partial Regex ElectricRequest();

    [GeneratedRegex(@"^(?:show(?:\s+me)?\s+)?(?:only\s+)?(?<month>[a-z]+)\s+(?:rides?|trips?)\s+from\s+"
        + @"(?<station>[a-z-]+(?:\s+[a-z-]+)*?)(?:,?\s+please)?[.!]?$", Options)]
    private static partial Regex MonthlyDepartureRequest();

    internal static object Interpret(InterpretRequest input, BikeShareFixture fixture)
    {
        if (input.Dashboard is null)
            return new { outcome = "unsupported", message = "Attach a dashboard from Dashboards to explore trips." };

        var message = input.Message.Trim();
        if (ElectricRequest().IsMatch(message))
            return Filter(new { bikeType = "e-bike" });

        var match = MonthlyDepartureRequest().Match(message);
        if (match.Success && DateOnly.TryParseExact(
                FormattableString.Invariant($"{fixture.Start.Year} {match.Groups["month"].Value} 01"),
                "yyyy MMMM dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var dateFrom))
        {
            var station = fixture.FindStation(match.Groups["station"].Value);
            if (station is null)
                return new { outcome = "clarify", message = "Which departure station should I use? Check the station name." };

            var dateTo = dateFrom.AddMonths(1).AddDays(-1);
            return Filter(new { dateFrom, dateTo, station });
        }

        return new { outcome = "clarify", message = "Which dashboard change and exact values should I use?" };
    }

    private static object Filter(object patch) =>
        new { outcome = "actions", actions = new[] { new { kind = "set_filters", patch } } };
}
