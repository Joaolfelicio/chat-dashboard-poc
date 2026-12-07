using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using DashboardPort.Http;

namespace DashboardPort.Infrastructure;

// The Container Apps ingress validates the token and owns this header in pilot mode.
internal sealed class PilotAccess(
    Guid tenant,
    Guid owner,
    Guid smoke,
    Guid benchmark,
    string benchmarkHost
)
{
    private const string PrincipalHeader = "X-MS-CLIENT-PRINCIPAL";
    private const string TenantClaim = "http://schemas.microsoft.com/identity/claims/tenantid";
    private const string ObjectClaim =
        "http://schemas.microsoft.com/identity/claims/objectidentifier";
    private const string RoleClaim = "http://schemas.microsoft.com/ws/2008/06/identity/claims/role";

    internal static PilotAccess FromConfig(IConfiguration config)
    {
        var tenant = ReadId("PILOT_TENANT_ID");
        var owner = ReadId("PILOT_OWNER_OBJECT_ID");
        var smoke = ReadId("PILOT_SMOKE_OBJECT_ID");
        var benchmark = ReadId("PILOT_BENCHMARK_OBJECT_ID");
        var host = config["PILOT_BENCHMARK_HOST"] ?? "";
        if (
            owner == smoke
            || owner == benchmark
            || smoke == benchmark
            || !host.EndsWith(".azurecontainerapps.io", StringComparison.Ordinal)
            || !host.Contains("---", StringComparison.Ordinal)
            || !host.All(character =>
                character is >= 'a' and <= 'z' or >= '0' and <= '9' or '.' or '-'
            )
        )
        {
            throw new InvalidOperationException(
                "Configure distinct pilot principals and a labeled benchmark hostname."
            );
        }
        return new PilotAccess(tenant, owner, smoke, benchmark, host);

        Guid ReadId(string setting) =>
            Guid.TryParse(config[setting], out var id) && id != Guid.Empty
                ? id
                : throw new InvalidOperationException($"Configure a valid {setting}.");
    }

    internal Task InvokeAsync(HttpContext context, RequestDelegate next) =>
        Status(context.Request) switch
        {
            401 => JsonRequest
                .Error(401, "sign_in_required", "Sign in to continue.")
                .ExecuteAsync(context),
            403 => JsonRequest
                .Error(403, "forbidden", "This account does not have access.")
                .ExecuteAsync(context),
            _ => next(context),
        };

    internal int Status(HttpRequest request)
    {
        var method = request.Method;
        var path = request.Path.Value ?? "";
        if (method == "GET" && path == "/healthz")
        {
            return 200;
        }
        var principal = ReadPrincipal(request);
        if (principal is null)
        {
            return 401;
        }
        if (
            principal.ReadId("tid", TenantClaim) != tenant
            || principal.ReadId("oid", ObjectClaim) is not { } id
        )
        {
            return 403;
        }
        if (
            id == owner
            || (
                id == smoke
                && principal.HasRole("Dashboard.Smoke.Read")
                && method == "QUERY"
                && path == "/api/dashboard"
            )
            || (
                id == benchmark
                && principal.HasRole("Dashboard.Benchmark.Run")
                && request.Host.Value == benchmarkHost
                && BenchmarkRoute(method, path)
            )
        )
        {
            return 200;
        }
        return 403;
    }

    private static bool BenchmarkRoute(string method, string path)
    {
        if (method == "QUERY")
        {
            return path == "/api/dashboard";
        }
        if (method == "POST")
        {
            return path == "/api/assistant/interpret";
        }
        if (method != "GET")
        {
            return false;
        }
        if (path == "/")
        {
            return true;
        }
        if (path.StartsWith("/assets/", StringComparison.Ordinal))
        {
            var asset = path["/assets/".Length..];
            return !asset.Contains('/')
                && !asset.Contains('\\')
                && (
                    asset.EndsWith(".js", StringComparison.Ordinal)
                    || asset.EndsWith(".css", StringComparison.Ordinal)
                );
        }
        return path.StartsWith("/api/trips/", StringComparison.Ordinal)
            && uint.TryParse(
                path.AsSpan("/api/trips/".Length),
                NumberStyles.AllowLeadingSign,
                CultureInfo.InvariantCulture,
                out _
            );
    }

    private static Principal? ReadPrincipal(HttpRequest request)
    {
        var encoded = request.Headers[PrincipalHeader];
        if (encoded.Count != 1 || encoded[0] is not { Length: > 0 and <= 16384 } value)
        {
            return null;
        }
        try
        {
            var output = JsonSerializer.Deserialize<Principal>(Convert.FromBase64String(value));
            return
                output is { AuthType: "aad", Claims: not null }
                && output.Claims.All(claim => claim is { Type: not null, Value: not null })
                ? output
                : null;
        }
        catch (Exception error) when (error is FormatException or JsonException)
        {
            return null;
        }
    }

    private sealed record Principal(
        [property: JsonPropertyName("auth_typ")] string AuthType,
        [property: JsonPropertyName("claims")] Claim[] Claims
    )
    {
        internal Guid? ReadId(string shortType, string longType)
        {
            var claims = Claims
                .Where(claim => claim.Type == shortType || claim.Type == longType)
                .Take(2)
                .ToArray();
            return claims.Length == 1 && Guid.TryParse(claims[0].Value, out var id) ? id : null;
        }

        internal bool HasRole(string role) =>
            Claims.Any(claim => (claim.Type is "roles" or RoleClaim) && claim.Value == role);
    }

    private sealed record Claim(
        [property: JsonPropertyName("typ")] string Type,
        [property: JsonPropertyName("val")] string Value
    );
}
