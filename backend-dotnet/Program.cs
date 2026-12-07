using DashboardPort;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 16 * 1024);
builder.Services.AddSingleton(Dashboard.Load(Path.Combine(AppContext.BaseDirectory, "bike-share-v1.json")));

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
app.Map("/api/dashboard", Api.Query);
app.MapPost("/api/assistant/interpret", Api.Interpret);

app.Run();
