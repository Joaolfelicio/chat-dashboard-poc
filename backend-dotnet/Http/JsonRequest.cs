using System.Text.Json;
using System.Text.Json.Serialization;

namespace DashboardPort.Http;

internal static class JsonRequest
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        NumberHandling = JsonNumberHandling.Strict,
        RespectNullableAnnotations = true,
    };

    internal static Task<IResult> Read<T>(HttpRequest request, Func<T, IResult> handler)
        where T : class => Read<T>(request, value => Task.FromResult(handler(value)));

    internal static Task<IResult> Read<T>(HttpRequest request, Func<T, Task<IResult>> handler)
        where T : class => ReadBody(request, value => handler(Decode<T>(value)));

    internal static T Decode<T>(JsonElement value)
        where T : class => value.Deserialize<T>(Json) ?? throw new JsonException();

    internal static async Task<IResult> ReadBody(
        HttpRequest request,
        Func<JsonElement, Task<IResult>> handler
    )
    {
        if (!request.HasJsonContentType())
        {
            return Error(415, "unsupported_media_type", "Send a JSON request body.");
        }
        JsonDocument body;
        try
        {
            body = await JsonDocument.ParseAsync(
                request.Body,
                cancellationToken: request.HttpContext.RequestAborted
            );
        }
        catch (BadHttpRequestException exception) when (exception.StatusCode == 413)
        {
            return Error(413, "request_too_large", "The request is too large.");
        }
        catch (JsonException)
        {
            return Error(400, "invalid_json", "The request body is not valid JSON.");
        }

        using (body)
        {
            try
            {
                return await handler(body.RootElement);
            }
            catch (JsonException)
            {
                // A valid JSON document may still violate the request schema.
            }
        }

        return Invalid("The request has invalid or unsupported fields.");
    }

    internal static IResult Invalid(string message) => Error(422, "invalid_input", message);

    internal static IResult Error(int status, string code, string message) =>
        Results.Json(new { code, message }, statusCode: status);
}
