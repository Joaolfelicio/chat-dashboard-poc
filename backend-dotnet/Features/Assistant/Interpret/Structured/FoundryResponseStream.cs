using System.Text;
using System.Text.Json;

namespace DashboardPort.Features.Assistant.Interpret.Structured;

internal static class FoundryResponseStream
{
    internal static async Task<JsonDocument> ReadAsync(
        Stream stream,
        Func<string, Task> onText,
        CancellationToken cancellation
    )
    {
        using var reader = new StreamReader(stream);
        var payload = new StringBuilder();
        while (await reader.ReadLineAsync(cancellation) is { } line)
        {
            if (line.StartsWith("data:", StringComparison.Ordinal))
            {
                if (payload.Length > 0)
                {
                    payload.Append('\n');
                }
                payload.Append(line.AsSpan(5).TrimStart());
                if (payload.Length > 1024 * 1024)
                {
                    throw new JsonException("Foundry event exceeded the response limit.");
                }
                continue;
            }
            if (line.Length != 0 || payload.Length == 0)
            {
                continue;
            }
            var data = payload.ToString();
            payload.Clear();
            if (data == "[DONE]")
            {
                break;
            }
            using var document = JsonDocument.Parse(data);
            var root = document.RootElement;
            switch (IntentExecutor.Text(root, "type"))
            {
                case "response.output_text.delta":
                    await onText(IntentExecutor.Text(root, "delta"));
                    break;
                case "response.completed":
                    if (root.TryGetProperty("response", out var response))
                    {
                        return JsonDocument.Parse(response.GetRawText());
                    }
                    throw new JsonException("Missing completed response.");
                case "error":
                case "response.failed":
                case "response.incomplete":
                    throw new JsonException("Foundry did not complete the interpretation.");
            }
        }
        throw new JsonException("Foundry stream ended before completion.");
    }
}
