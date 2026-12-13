using System.Text;
using System.Text.Json;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

// Only the text inside a clarification can be shown before the full plan is validated.
internal sealed class ClarificationPreview(Func<string, Task> emit)
{
    private readonly StringBuilder output = new();
    private const int MaxPlanCharacters = 16 * 1024;
    private int shown;

    internal int Shown => shown;

    internal async Task AppendAsync(string delta)
    {
        if (output.Length > MaxPlanCharacters || delta.Length > MaxPlanCharacters - output.Length)
        {
            throw new JsonException("The streamed plan is too long.");
        }
        output.Append(delta);
        var text = ReadQuestionPrefix(Encoding.UTF8.GetBytes(output.ToString()))?.TrimStart();
        if (text is not null && text.Length > shown && text.EnumerateRunes().Count() <= 300)
        {
            await emit(text[shown..]);
            shown = text.Length;
        }
    }

    private static string? ReadQuestionPrefix(ReadOnlySpan<byte> bytes)
    {
        var reader = new Utf8JsonReader(bytes, isFinalBlock: false, state: default);
        if (
            !reader.Read()
            || reader.TokenType != JsonTokenType.StartObject
            || !ReadValue(ref reader, JsonTokenType.PropertyName, "plan"u8)
            || !reader.Read()
            || reader.TokenType != JsonTokenType.StartObject
            || !ReadValue(ref reader, JsonTokenType.PropertyName, "type"u8)
            || !ReadValue(ref reader, JsonTokenType.String, "clarify"u8)
            || !ReadValue(ref reader, JsonTokenType.PropertyName, "reason"u8)
            || !reader.Read()
            || reader.TokenType != JsonTokenType.String
            || !(reader.ValueTextEquals("missing_value"u8) || reader.ValueTextEquals("ambiguous"u8))
            || !ReadValue(ref reader, JsonTokenType.PropertyName, "question"u8)
        )
        {
            return null;
        }
        var prefix = bytes[(int)reader.BytesConsumed..];
        while (!prefix.IsEmpty && prefix[0] is 9 or 10 or 13 or 32)
        {
            prefix = prefix[1..];
        }
        if (prefix.IsEmpty || prefix[0] != (byte)'"')
        {
            return null;
        }
        if (reader.Read())
        {
            return reader.TokenType == JsonTokenType.String ? reader.GetString() : null;
        }
        // A delta can split a JSON escape or a surrogate pair. Wait for the next delta in that case.
        try
        {
            return JsonSerializer.Deserialize<string>(Encoding.UTF8.GetString(prefix) + '"');
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static bool ReadValue(
        ref Utf8JsonReader reader,
        JsonTokenType type,
        ReadOnlySpan<byte> value
    ) => reader.Read() && reader.TokenType == type && reader.ValueTextEquals(value);
}
