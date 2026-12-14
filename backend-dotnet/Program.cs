using DashboardPort.Data;
using DashboardPort.Features.Analytics.RecordInteraction;
using DashboardPort.Features.Assistant.Interpret;
using DashboardPort.Features.Assistant.Interpret.Decision;
using DashboardPort.Features.Assistant.Interpret.Structured;
using DashboardPort.Features.Dashboard.Query;
using DashboardPort.Features.Maintenance;
using DashboardPort.Features.Trips.GetDetails;
using DashboardPort.Http;
using DashboardPort.Infrastructure;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 16 * 1024);
var mode = builder.Configuration["APP_MODE"] ?? "local";
if (mode is not ("local" or "pilot" or "hold"))
{
    throw new InvalidOperationException("Use local, pilot, or hold for APP_MODE.");
}
var pilot = mode == "pilot";
if (pilot)
{
    builder.Logging.AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.Warning);
}
var access = pilot ? PilotAccess.FromConfig(builder.Configuration) : null;
if (mode != "hold")
{
    builder.Services.AddSingleton(
        BikeShareFixture.Load(Path.Combine(AppContext.BaseDirectory, "bike-share-v1.json"))
    );
    builder.Services.AddSingleton<DashboardView>();
    builder.Services.AddSingleton(_ => ContainerAppIdentity.FromConfig(builder.Configuration));
    builder.Services.AddSingleton(services =>
        CosmosDocuments.FromConfig(
            builder.Configuration,
            services.GetRequiredService<ContainerAppIdentity>()
        )
    );
    builder.Services.AddSingleton<CosmosTrips>();

    var adoptionStore = pilot ? "cosmos" : builder.Configuration["ADOPTION_STORE"] ?? "memory";
    switch (adoptionStore)
    {
        case "memory":
            builder.Services.AddSingleton<IAdoptionStore, MemoryAdoption>();
            break;
        case "cosmos":
            builder.Services.AddSingleton<IAdoptionStore>(services =>
                CosmosAdoption.FromConfig(
                    builder.Configuration,
                    services.GetRequiredService<CosmosDocuments>()
                )
            );
            break;
        default:
            throw new InvalidOperationException("Use memory or cosmos for ADOPTION_STORE.");
    }
}

var app = builder.Build();
if (access is not null)
{
    app.Use(access.InvokeAsync);
}
var cosmos = pilot ? app.Services.GetRequiredService<CosmosTrips>() : null;
app.MapGet("/healthz", async (HttpContext context, CancellationToken cancellation) =>
{
    if (cosmos is not null && await cosmos.GetAsync(1, cancellation) is null)
    {
        return TripsUnavailable();
    }
    if (app.Configuration["CONTAINER_APP_REVISION"] is { Length: > 0 } revision)
    {
        context.Response.Headers["Pilot-Revision"] = revision;
    }
    return Results.Ok(new { status = "ready" });
});

if (mode != "hold")
{
    app.Use(
        async (context, next) =>
        {
            try
            {
                await next(context);
            }
            catch (MaintenanceStorageException) when (!context.Response.HasStarted)
            {
                await JsonRequest
                    .Error(503, "unavailable", "The maintenance queue is temporarily unavailable.")
                    .ExecuteAsync(context);
            }
            catch (TripStorageException) when (!context.Response.HasStarted)
            {
                await TripsUnavailable().ExecuteAsync(context);
            }
        }
    );

    var assets = Path.GetFullPath(
        builder.Configuration["APP_ASSETS_DIR"]
            ?? Path.Combine(builder.Environment.ContentRootPath, "../frontend/dist")
    );
    if (Directory.Exists(assets))
    {
        var files = new PhysicalFileProvider(assets);
        app.Lifetime.ApplicationStopped.Register(files.Dispose);
        app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
        app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
    }
}

using var structured = mode switch
{
    "local" when builder.Configuration["ASSISTANT_PROVIDER"] == "structured" =>
        StructuredClient.FromConfig(builder.Configuration),
    "pilot" when builder.Configuration["PILOT_ASSISTANT_PROVIDER"] == "structured" =>
        StructuredClient.FromConfig(
            builder.Configuration,
            app.Services.GetRequiredService<ContainerAppIdentity>()
        ),
    _ => null,
};
using var decision =
    mode == "hold" || structured is not null
        ? null
        : DecisionClient.FromConfig(builder.Configuration, app.Services, pilot);
if (mode != "hold")
{
    var maintenance = new MaintenanceAccess(
        MaintenanceFixture.Load(
            Path.Combine(AppContext.BaseDirectory, "fleet-maintenance-v1.json")
        ),
        pilot ? "person-alex" : builder.Configuration["FLEET_LOCAL_VIEWER"] ?? "person-alex",
        pilot ? new MaintenanceCosmos(app.Services.GetRequiredService<CosmosDocuments>()) : null
    );
    QueryDashboardEndpoint.Map(app, cosmos, maintenance);
    MaintenanceAssigneesEndpoint.Map(app, maintenance);
    MaintenanceDetailsEndpoint.Map(app, maintenance);
    InterpretMessageEndpoint.Map(app, decision, structured, cosmos, maintenance);
    GetTripDetailsEndpoint.Map(app, cosmos);
    RecordInteractionEndpoint.Map(app);
}

app.Run();

static IResult TripsUnavailable() =>
    JsonRequest.Error(503, "unavailable", "The service is temporarily unavailable. Try again.");
