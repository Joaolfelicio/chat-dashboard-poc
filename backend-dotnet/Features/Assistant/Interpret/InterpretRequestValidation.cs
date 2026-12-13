using DashboardPort.Data;

namespace DashboardPort.Features.Assistant.Interpret;

internal static class InterpretRequestValidation
{
    internal static string? InvalidReason(InterpretRequest input, BikeShareFixture fixture)
    {
        if (input.RecentMessages.Any(message => message is null))
        {
            return "The request has invalid or unsupported fields.";
        }
        if (
            !ValidMessage(input.Message)
            || input.RecentMessages.Length > 4
            || input.RecentMessages.Any(m =>
                m.Role is not ("user" or "assistant") || !ValidMessage(m.Text)
            )
        )
        {
            return "Send a message of 1–2000 characters and up to four recent messages.";
        }
        if (input.Dashboard is { } view)
        {
            if (view.Query.InvalidReason(fixture) is { } invalid)
            {
                return invalid;
            }
            if (
                view.PreviousCountFilters is { } previous
                && (view.Query with { Filters = previous }).InvalidReason(fixture)
                    is { } countInvalid
            )
            {
                return countInvalid;
            }
            if (view.TrendMode is not ("line" or "bar"))
            {
                return "The request has invalid or unsupported fields.";
            }
            if (view.SelectedTripId == 0 || view.LastOpenedTripId == 0)
            {
                return "Trip ID must be positive.";
            }
            if (view.RankedTripIds.Length > 8 || view.RankedTripIds.Contains(0U))
            {
                return "Ranked trips must contain up to eight positive trip IDs.";
            }
        }

        return null;
    }

    private static bool ValidMessage(string value) =>
        !string.IsNullOrWhiteSpace(value) && value.EnumerateRunes().Count() <= 2000;
}
