using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

namespace DashboardPort.Features.Assistant.Interpret;

internal sealed class AssistantEventStream(Func<AssistantEventStream, Task> write) : IResult
{
    private HttpResponse? response;
    private CancellationToken cancellation;

    public async Task ExecuteAsync(HttpContext context)
    {
        response = context.Response;
        cancellation = context.RequestAborted;
        context.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
        response.ContentType = "text/event-stream";
        response.Headers.CacheControl = "no-store, no-transform";
        await write(this);
    }

    internal async Task SendAsync(string name, object data)
    {
        var json = JsonSerializer.Serialize(data, JsonSerializerOptions.Web);
        var target = response
            ?? throw new InvalidOperationException("The event stream has not started.");
        await target.WriteAsync($"event: {name}\ndata: {json}\n\n", cancellation);
        await target.Body.FlushAsync(cancellation);
    }
}
