using System.Text.Json;

namespace DashboardPort.Features.Assistant.Interpret;

internal sealed record FoundryError(int Status, string Code, string Message);

internal sealed record FoundryUsage(uint InputTokens, uint OutputTokens);

internal static class FoundryProtocol
{
    private static readonly string[] AllowedHosts =
    [
        ".services.ai.azure.com",
        ".cognitiveservices.azure.com",
        ".openai.azure.com",
    ];

    internal static bool IsFoundryEndpoint(Uri endpoint) =>
        endpoint.IsAbsoluteUri
        && endpoint.Scheme == Uri.UriSchemeHttps
        && endpoint.IsDefaultPort
        && endpoint.UserInfo.Length == 0
        && endpoint.Query.Length == 0
        && endpoint.Fragment.Length == 0
        && endpoint.AbsolutePath == "/"
        && AllowedHosts.Any(suffix =>
            endpoint.IdnHost.EndsWith(suffix, StringComparison.OrdinalIgnoreCase)
        );

    internal static FoundryUsage? ReadUsage(JsonElement root)
    {
        if (!root.TryGetProperty("usage", out var usage) || usage.ValueKind != JsonValueKind.Object)
        {
            return null;
        }
        return
            Tokens(usage, "input_tokens", "prompt_tokens") is { } input
            && Tokens(usage, "output_tokens", "completion_tokens") is { } output
            ? new FoundryUsage(input, output)
            : null;
    }

    private static uint? Tokens(JsonElement usage, string primary, string alternate) =>
        (usage.TryGetProperty(primary, out var value) || usage.TryGetProperty(alternate, out value))
        && value.ValueKind == JsonValueKind.Number
        && value.TryGetUInt32(out var tokens)
            ? tokens
            : null;

    internal static string ProviderErrorCode(int status) =>
        status switch
        {
            400 or 422 => "provider_request_rejected",
            401 => "provider_unauthenticated",
            403 => "provider_forbidden",
            404 => "provider_deployment_missing",
            429 => "provider_rate_limited",
            _ => "provider_failure",
        };
}
