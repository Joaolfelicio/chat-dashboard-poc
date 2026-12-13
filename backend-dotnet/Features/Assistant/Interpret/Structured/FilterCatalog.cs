using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using DashboardPort.Data;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal sealed record FilterField(
    string Description,
    string Type = "string",
    IReadOnlyDictionary<string, string>? Choices = null
)
{
    internal object Schema =>
        Choices is null ? new { type = Type } : IntentContract.Choice(Choices.Keys.ToArray());
}

internal sealed class FilterCatalog(BikeShareFixture fixture)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    internal IReadOnlyDictionary<string, FilterField> Fields { get; } = DefineFields(fixture);

    internal static Dictionary<string, JsonElement> Values(DashboardFilters filters) =>
        JsonSerializer
            .SerializeToElement(filters, Json)
            .EnumerateObject()
            .ToDictionary(property => property.Name, property => property.Value);

    internal static DashboardFilters Read(Dictionary<string, JsonElement> filters) =>
        JsonSerializer.SerializeToElement(filters).Deserialize<DashboardFilters>(Json)!;

    internal JsonElement ParseValue(string field, JsonElement value)
    {
        var definition = Fields[field];
        if (definition.Type == "integer")
        {
            if (value.ValueKind == JsonValueKind.Number && value.TryGetUInt32(out _))
            {
                return value;
            }
            throw new JsonException("Invalid filter duration.");
        }
        if (value.ValueKind != JsonValueKind.String || value.GetString() is not { } text)
        {
            throw new JsonException("Expected a string filter value.");
        }
        var valid =
            definition.Choices is { } choices ? choices.ContainsKey(text)
            : field == "text"
                ? text == text.Trim() && text.EnumerateRunes().Count() is >= 1 and <= 100
            : DateOnly.TryParseExact(
                text,
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out _
            );
        return valid ? value : throw new JsonException("Invalid filter value.");
    }

    internal JsonElement? ResolveLiteral(string field, string literal)
    {
        if (field == "text")
        {
            return ParseValue(field, JsonSerializer.SerializeToElement(literal.Trim()));
        }
        if (Fields[field].Choices is not { } choices)
        {
            throw new JsonException("Field does not accept literal references.");
        }
        var key = choices
            .FirstOrDefault(choice =>
                string.Equals(choice.Key, literal, StringComparison.OrdinalIgnoreCase)
                || string.Equals(choice.Value, literal, StringComparison.OrdinalIgnoreCase)
            )
            .Key;
        return key is null ? null : JsonSerializer.SerializeToElement(key);
    }

    private static Dictionary<string, FilterField> DefineFields(BikeShareFixture fixture)
    {
        var names = fixture.Stations.ToDictionary(station => station.Id, station => station.Name);
        var pickup = new Dictionary<string, string>(names)
        {
            ["downtown"] = "Any downtown departure station",
        };
        return new()
        {
            ["station"] = new("Departure or pickup station", Choices: pickup),
            ["destinationStation"] = new("Arrival or dropoff station", Choices: names),
            ["dayOfWeek"] = new(
                "Named weekday",
                Choices: new[]
                {
                    DayOfWeek.Monday,
                    DayOfWeek.Tuesday,
                    DayOfWeek.Wednesday,
                    DayOfWeek.Thursday,
                    DayOfWeek.Friday,
                    DayOfWeek.Saturday,
                    DayOfWeek.Sunday,
                }.ToDictionary(day => day.ToString().ToLowerInvariant(), day => day.ToString())
            ),
            ["bikeType"] = new(
                "Bike type",
                Choices: new Dictionary<string, string>
                {
                    ["classic"] = "Classic, pedal-only bikes",
                    ["e-bike"] = "Electric or motor-assisted bikes",
                }
            ),
            ["dayType"] = new(
                "Whole weekday or weekend category",
                Choices: new Dictionary<string, string>
                {
                    ["weekday"] = "Monday through Friday",
                    ["weekend"] = "Saturday and Sunday",
                }
            ),
            ["dateFrom"] = new("Inclusive start date, as YYYY-MM-DD"),
            ["dateTo"] = new("Inclusive end date, as YYYY-MM-DD"),
            ["text"] = new("Plain search text in the trip table"),
            ["minDurationMinutes"] = new("Minimum trip duration in whole minutes", "integer"),
        };
    }
}
