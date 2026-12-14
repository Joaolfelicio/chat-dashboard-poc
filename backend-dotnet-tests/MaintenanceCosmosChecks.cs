using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using DashboardPort.Features.Maintenance;
using DashboardPort.Infrastructure;
using static MaintenanceFixtureChecks;

internal static class MaintenanceCosmosChecks
{
    internal static async Task RunAsync()
    {
        var fixture = MaintenanceFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "fleet-maintenance-v1.json")
        );
        var north = fixture.JobsForShop("shop-north");
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
        };
        using var identity = new ContainerAppIdentity(
            new HttpClient(
                new Transport(_ =>
                    new(HttpStatusCode.OK)
                    {
                        Content = JsonContent.Create(
                            new
                            {
                                access_token = "maintenance-test",
                                expires_on = DateTimeOffset
                                    .UtcNow.AddMinutes(10)
                                    .ToUnixTimeSeconds(),
                            }
                        ),
                    }
                )
            ),
            new Uri("http://localhost/msi/token"),
            "test-header",
            Guid.NewGuid(),
            TimeProvider.System
        );
        var calls = 0;
        var error = "incomplete";
        using var client = new CosmosDocuments(
            new HttpClient(
                new Transport(request =>
                {
                    calls++;
                    RequireFleet(
                        request.RequestUri?.AbsolutePath == "/dbs/dashboard/colls/maintenance/docs",
                        "Fleet collection selection."
                    );
                    RequireFleet(
                        request.Headers.GetValues("x-ms-documentdb-partitionkey").Single()
                            == "[\"shop-north\"]",
                        "Correct partition."
                    );
                    RequireFleet(
                        Uri.UnescapeDataString(request.Headers.GetValues("Authorization").Single())
                            == "type=aad&ver=1.0&sig=maintenance-test",
                        "Managed identity."
                    );
                    var second = request.Headers.TryGetValues("x-ms-continuation", out var values);
                    if (second)
                    {
                        RequireFleet(
                            values!.Single() == "more-fleet",
                            "Forward opaque continuation."
                        );
                    }
                    var rows = error switch
                    {
                        "incomplete" => north.Take(100),
                        "cross-shop" => fixture.JobsForShop("shop-south"),
                        "repeat" => Array.Empty<ServiceJob>(),
                        _ => second ? north.Skip(100) : north.Take(100),
                    };
                    var result = new HttpResponseMessage(HttpStatusCode.OK)
                    {
                        Content = JsonContent.Create(
                            new Dictionary<string, object> { ["Documents"] = rows },
                            options: options
                        ),
                    };
                    if (error == "repeat" || (error == "" && !second))
                    {
                        result.Headers.Add("x-ms-continuation", "more-fleet");
                    }
                    return result;
                })
            ),
            new Uri("https://example.documents.azure.com/"),
            identity,
            "dashboard"
        );
        var access = new MaintenanceAccess(fixture, "person-casey", new MaintenanceCosmos(client));
        RequireFleet(
            await access.ViewAsync("shop-south", default) is null && calls == 0,
            "Deny before fetching an unapproved shop."
        );
        foreach (var expectedError in new[] { "incomplete", "cross-shop", "repeat" })
        {
            error = expectedError;
            try
            {
                await access.ViewAsync("shop-north", default);
                throw new InvalidOperationException(
                    $"Accepting a {error} read would expose incorrect results."
                );
            }
            catch (MaintenanceStorageException)
            {
                // A failed partial read must not populate the snapshot.
            }
        }
        error = "";
        var authorized = await access.ViewAsync("shop-north", default);
        RequireFleet(
            authorized?.Jobs.Count == 3 && calls == 6,
            "Fully read the partition and apply job-level access."
        );
        RequireFleet(
            (await access.ViewAsync("shop-north", default))?.Jobs.Count == 3 && calls == 6,
            "Reuse a fully verified immutable snapshot only."
        );
    }

    private sealed class Transport(Func<HttpRequestMessage, HttpResponseMessage> reply)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        ) => Task.FromResult(reply(request));
    }
}
