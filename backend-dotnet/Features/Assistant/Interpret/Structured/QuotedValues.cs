using System.Text;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal sealed record QuotedValues(string Message, IReadOnlyDictionary<string, string> Values)
{
    internal static QuotedValues Extract(string message)
    {
        var masked = new StringBuilder();
        var values = new Dictionary<string, string>();
        for (var index = 0; index < message.Length; )
        {
            var start = message[index];
            var end = start switch
            {
                '"' => '"',
                '“' => '”',
                '‘' => '’',
                '\'' when index == 0 || !char.IsLetter(message[index - 1]) => '\'',
                _ => '\0',
            };
            var closing = end == '\0' ? -1 : ClosingQuote(message, index + 1, start, end);
            if (closing < 0)
            {
                masked.Append(message[index++]);
                continue;
            }
            var reference = $"L{values.Count + 1}";
            values.Add(reference, message[(index + 1)..closing]);
            masked.Append('⟦').Append(reference).Append('⟧');
            index = closing + 1;
        }
        return new QuotedValues(masked.ToString(), values);
    }

    private static int ClosingQuote(string message, int index, char start, char end)
    {
        for (; index < message.Length; index++)
        {
            if (start == '"' && message[index] == '\\')
            {
                index++;
                continue;
            }
            if (
                message[index] == end
                && !(
                    end is '\'' or '’'
                    && index + 1 < message.Length
                    && char.IsLetter(message[index + 1])
                )
            )
            {
                return index;
            }
        }
        return -1;
    }
}
