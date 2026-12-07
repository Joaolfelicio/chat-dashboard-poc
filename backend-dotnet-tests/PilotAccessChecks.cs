using System.Text.Json;
using DashboardPort.Infrastructure;
using Microsoft.AspNetCore.Http;

internal static class PilotAccessChecks
{
    internal static void Run()
    {
        var tenant = Guid.NewGuid();
        var owner = Guid.NewGuid();
        var smoke = Guid.NewGuid();
        var benchmark = Guid.NewGuid();
        const string host = "dash---candidate.example.azurecontainerapps.io";
        var access = new PilotAccess(tenant, owner, smoke, benchmark, host);

        var ownerPrincipal = Principal(tenant, owner);
        var smokePrincipal = Principal(tenant, smoke, "Dashboard.Smoke.Read");
        var benchmarkPrincipal = Principal(tenant, benchmark, "Dashboard.Benchmark.Run");

        Check(200, "GET", "/healthz");
        Check(401, "GET", "/");
        Check(401, "QUERY", "/api/dashboard", "invalid-header");
        Check(401, "GET", "/", Encode(new { auth_typ = "aad", claims = new string?[] { null } }));
        Check(401, "GET", "/", ownerPrincipal, duplicateHeader: true);
        Check(403, "GET", "/", Principal(Guid.NewGuid(), owner));
        Check(403, "GET", "/", Principal(tenant, owner, duplicateId: true));
        Check(403, "GET", "/", Principal(tenant, Guid.NewGuid()));
        Check(200, "GET", "/", ownerPrincipal);
        Check(200, "POST", "/api/analytics/interactions", ownerPrincipal);
        Check(200, "QUERY", "/api/dashboard", smokePrincipal);
        Check(403, "QUERY", "/api/dashboard", Principal(tenant, smoke, "Dashboard.Benchmark.Run"));
        Check(403, "GET", "/", smokePrincipal);
        Check(403, "POST", "/api/assistant/interpret", smokePrincipal);
        Check(403, "POST", "/api/analytics/interactions", smokePrincipal);
        Check(200, "GET", "/", benchmarkPrincipal);
        Check(200, "QUERY", "/api/dashboard", benchmarkPrincipal);
        Check(200, "GET", "/assets/dashboard.js", benchmarkPrincipal);
        Check(200, "GET", "/api/trips/12", benchmarkPrincipal);
        Check(200, "POST", "/api/assistant/interpret", benchmarkPrincipal);
        Check(403, "GET", "/assets/nested/unsafe.css", benchmarkPrincipal);
        Check(403, "GET", "/api/analytics/report", benchmarkPrincipal);
        Check(403, "POST", "/api/analytics/interactions", benchmarkPrincipal);
        Check(403, "GET", "/", benchmarkPrincipal, target: "dash.example.azurecontainerapps.io");
        Check(403, "GET", "/", Principal(tenant, benchmark));

        Console.WriteLine("Passed 24 pilot access cases.");

        void Check(
            int expected,
            string method,
            string path,
            string? principal = null,
            string target = host,
            bool duplicateHeader = false
        )
        {
            var request = new DefaultHttpContext().Request;
            request.Method = method;
            request.Path = path;
            request.Host = new HostString(target);
            if (principal is not null)
            {
                request.Headers["x-ms-client-principal"] = duplicateHeader
                    ? new string[] { principal, principal }
                    : principal;
            }
            if (access.Status(request) != expected)
            {
                throw new InvalidOperationException($"Expected {expected} for {method} {path}.");
            }
        }
    }

    private static string Principal(
        Guid tenant,
        Guid actor,
        string? role = null,
        bool duplicateId = false
    )
    {
        var claims = new List<object>
        {
            new
            {
                typ = "http://schemas.microsoft.com/identity/claims/tenantid",
                val = tenant.ToString(),
            },
            new
            {
                typ = "http://schemas.microsoft.com/identity/claims/objectidentifier",
                val = actor.ToString(),
            },
        };
        if (role is not null)
        {
            claims.Add(new { typ = "roles", val = role });
        }
        if (duplicateId)
        {
            claims.Add(new { typ = "oid", val = actor.ToString() });
        }
        return Encode(new { auth_typ = "aad", claims });
    }

    private static string Encode(object principal) =>
        Convert.ToBase64String(JsonSerializer.SerializeToUtf8Bytes(principal));
}
