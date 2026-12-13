using System.Text;
using System.Text.Json;
using DashboardPort.Features.Assistant.Interpret;
using DashboardPort.Features.Assistant.Interpret.Structured;
using Microsoft.AspNetCore.Http;

internal static class AssistantStreamChecks
{
    internal static async Task RunAsync()
    {
        var events = new List<string>();
        var preview = new ClarificationPreview(text =>
        {
            events.Add(text);
            return Task.CompletedTask;
        });

        await preview.AppendAsync(
            """{"plan":{"type":"clarify","reason":"ambiguous","question":"Which """
        );
        Require(
            events.SequenceEqual(["Which "]),
            "The clarification's text appears before the full plan."
        );
        await preview.AppendAsync("""caf\u00""");
        Require(events.Count == 1, "A split Unicode escape is never sent as raw output.");
        await preview.AppendAsync("""E9?"}}""");
        Require(
            string.Concat(events) == "Which café?",
            "The stream reconstructs Unicode correctly."
        );

        var protectedPlan = new ClarificationPreview(_ =>
            throw new InvalidOperationException("A plan must never be shown.")
        );
        await protectedPlan.AppendAsync(
            """{"plan":{"type":"edit","steps":[{"kind":"set_filter","field":"station","value":"market"}]}}"""
        );
        var outOfScope = new ClarificationPreview(_ =>
            throw new InvalidOperationException("An unsupported question must never be shown.")
        );
        await outOfScope.AppendAsync(
            """{"plan":{"type":"clarify","reason":"out_of_scope","question":"Arbitrary text."}}"""
        );

        var wire = string.Concat(
            "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"Hello\"}\n\n",
            "event: response.completed\ndata: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\"}}\n\n"
        );
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes(wire));
        var deltas = new List<string>();
        using var finished = await FoundryResponseStream.ReadAsync(
            stream,
            text =>
            {
                deltas.Add(text);
                return Task.CompletedTask;
            },
            CancellationToken.None
        );
        Require(
            deltas.SequenceEqual(["Hello"])
                && finished.RootElement.GetProperty("status").GetString() == "completed",
            "The Foundry bridge reads text deltas and the completed response."
        );
        using var partial = new MemoryStream(
            Encoding.UTF8.GetBytes(
                wire[..wire.IndexOf("event: response.completed", StringComparison.Ordinal)]
            )
        );
        try
        {
            using var invalid = await FoundryResponseStream.ReadAsync(
                partial,
                _ => Task.CompletedTask,
                CancellationToken.None
            );
            throw new InvalidOperationException("The partial response was accepted.");
        }
        catch (JsonException)
        {
            // Incomplete provider streams never produce a final plan.
        }

        using var httpBody = new MemoryStream();
        var context = new DefaultHttpContext();
        context.Response.Body = httpBody;
        await new AssistantEventStream(async events =>
        {
            await events.SendAsync("phase", new { phase = "interpreting" });
            await events.SendAsync("text", new { text = "Which café?" });
        }).ExecuteAsync(context);
        var payload = Encoding.UTF8.GetString(httpBody.ToArray());
        Require(
            context.Response.ContentType == "text/event-stream"
                && payload.StartsWith("event: phase\ndata: ", StringComparison.Ordinal)
                && payload.Contains("\n\nevent: text\ndata: ", StringComparison.Ordinal)
                && payload.EndsWith("\n\n", StringComparison.Ordinal),
            "The HTTP response frames progress and text as SSE."
        );
        Console.WriteLine(
            "Passed assistant stream framing, clarification, and incomplete-response checks."
        );
    }

    private static void Require(bool condition, string message)
    {
        if (!condition)
        {
            throw new InvalidOperationException(message);
        }
    }
}
