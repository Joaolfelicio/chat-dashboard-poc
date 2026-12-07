using DashboardPort.Data;
using DashboardPort.Features.Analytics.RecordInteraction;
using DashboardPort.Features.Assistant.Interpret;
using DashboardPort.Features.Assistant.Interpret.Decision;
using DashboardPort.Features.Dashboard.Query;
using DashboardPort.Features.Trips.GetDetails;
using DashboardPort.Infrastructure;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 16 * 1024);
builder.Services.AddSingleton(BikeShareFixture.Load(Path.Combine(AppContext.BaseDirectory, "bike-share-v1.json")));

builder.Services.AddSingleton<DashboardView>();
builder.Services.AddSingleton(_ => ContainerAppIdentity.FromConfig(builder.Configuration));
switch (builder.Configuration["ADOPTION_STORE"] ?? "memory")
{
    case "memory":
        builder.Services.AddSingleton<IAdoptionStore, MemoryAdoption>();
        break;
    case "cosmos":
        builder.Services.AddSingleton<IAdoptionStore>(services =>
            CosmosAdoption.FromConfig(builder.Configuration, services.GetRequiredService<ContainerAppIdentity>()));
        break;
    default:
        throw new InvalidOperationException("Use memory or cosmos for ADOPTION_STORE.");
}

var app = builder.Build();
var assets = Path.GetFullPath(builder.Configuration["APP_ASSETS_DIR"] ??
    Path.Combine(builder.Environment.ContentRootPath, "../frontend/dist"));
if (Directory.Exists(assets))
{
    var files = new PhysicalFileProvider(assets);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
}

app.MapGet("/healthz", () => Results.Ok(new { status = "ready" }));
QueryDashboardEndpoint.Map(app);
using var decision = DecisionClient.FromConfig(builder.Configuration, app.Services);
InterpretMessageEndpoint.Map(app, decision);
GetTripDetailsEndpoint.Map(app);
RecordInteractionEndpoint.Map(app);

app.Run();
