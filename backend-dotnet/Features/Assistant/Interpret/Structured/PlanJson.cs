using System.Text.Json;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal static class PlanJson
{
    internal static JsonElement[] Items(JsonElement owner, string property, int maximum)
    {
        var value = owner.GetProperty(property);
        return value.ValueKind == JsonValueKind.Array && value.GetArrayLength() <= maximum
            ? value.EnumerateArray().ToArray()
            : throw new JsonException("Invalid dashboard step list.");
    }

    internal static uint Number(JsonElement owner, string property)
    {
        var value = owner.GetProperty(property);
        return value.ValueKind == JsonValueKind.Number && value.TryGetUInt32(out var number)
            ? number
            : throw new JsonException("Invalid plan number.");
    }

    internal static string Text(JsonElement owner, string property) =>
        owner.ValueKind == JsonValueKind.Object
        && owner.TryGetProperty(property, out var value)
        && value.ValueKind == JsonValueKind.String
        && value.GetString() is { } text
            ? text
            : throw new JsonException("Missing plan string.");

    internal static string Choice(JsonElement owner, string property, params string[] choices)
    {
        var value = Text(owner, property);
        return choices.Contains(value) ? value : throw new JsonException("Invalid plan value.");
    }

    internal static void RequireShape(JsonElement value, params string[] properties)
    {
        if (
            value.ValueKind != JsonValueKind.Object
            || !value
                .EnumerateObject()
                .Select(field => field.Name)
                .Order(StringComparer.Ordinal)
                .SequenceEqual(properties.Order(StringComparer.Ordinal))
        )
        {
            throw new JsonException("Unexpected dashboard plan fields.");
        }
    }
}
