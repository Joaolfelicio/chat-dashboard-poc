using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;

namespace DashboardPort.Infrastructure;

internal sealed class ContainerAppIdentity(
    HttpClient http,
    Uri endpoint,
    string header,
    Guid clientId,
    TimeProvider clock
) : IDisposable
{
    private readonly ConcurrentDictionary<string, TokenSlot> tokens = new();

    internal static ContainerAppIdentity FromConfig(IConfiguration config)
    {
        if (
            !Uri.TryCreate(config["IDENTITY_ENDPOINT"], UriKind.Absolute, out var endpoint)
            || endpoint.Scheme is not ("http" or "https")
            || endpoint.UserInfo.Length != 0
            || endpoint.Fragment.Length != 0
            || endpoint.Query.Length != 0
            || endpoint.Host.Length == 0
            || config["IDENTITY_HEADER"] is not { Length: > 0 } header
            || !Guid.TryParse(config["AZURE_CLIENT_ID"], out var clientId)
            || clientId == Guid.Empty
        )
        {
            throw new InvalidOperationException(
                "Configure the Container Apps user-assigned managed identity."
            );
        }
        return new ContainerAppIdentity(
            new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false })
            {
                Timeout = TimeSpan.FromSeconds(3),
                MaxResponseContentBufferSize = 64 * 1024,
            },
            endpoint,
            header,
            clientId,
            TimeProvider.System
        );
    }

    internal async Task<string?> GetTokenAsync(string resource, CancellationToken cancellation)
    {
        var slot = tokens.GetOrAdd(resource, _ => new TokenSlot());
        await slot.Lock.WaitAsync(cancellation);
        try
        {
            if (slot.Token is not null && IsFresh(slot.Expires))
            {
                return slot.Token;
            }
            var target = QueryHelpers.AddQueryString(
                endpoint.AbsoluteUri,
                new Dictionary<string, string?>
                {
                    ["api-version"] = "2019-08-01",
                    ["resource"] = resource,
                    ["client_id"] = clientId.ToString("D"),
                }
            );
            using var request = new HttpRequestMessage(HttpMethod.Get, target);
            request.Headers.Add("X-IDENTITY-HEADER", header);
            using var reply = await http.SendAsync(request, cancellation);
            if (!reply.IsSuccessStatusCode)
            {
                return null;
            }
            using var document = JsonDocument.Parse(
                await reply.Content.ReadAsByteArrayAsync(cancellation)
            );
            var root = document.RootElement;
            if (
                root.ValueKind != JsonValueKind.Object
                || !root.TryGetProperty("access_token", out var token)
                || token.ValueKind != JsonValueKind.String
                || token.GetString() is not { Length: > 0 } value
                || !root.TryGetProperty("expires_on", out var expiry)
                || !long.TryParse(
                    expiry.ToString(),
                    NumberStyles.None,
                    CultureInfo.InvariantCulture,
                    out var expires
                )
                || !IsFresh(expires)
            )
            {
                return null;
            }
            slot.Token = value;
            slot.Expires = expires;
            return value;
        }
        catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
        {
            return null;
        }
        catch (Exception error) when (error is HttpRequestException or JsonException)
        {
            return null;
        }
        finally
        {
            slot.Lock.Release();
        }
    }

    private bool IsFresh(long expiry) => expiry > clock.GetUtcNow().ToUnixTimeSeconds() + 60;

    public void Dispose()
    {
        http.Dispose();
        foreach (var slot in tokens.Values)
            slot.Lock.Dispose();
    }

    private sealed class TokenSlot
    {
        internal readonly SemaphoreSlim Lock = new(1);
        internal string? Token;
        internal long Expires;
    }
}
