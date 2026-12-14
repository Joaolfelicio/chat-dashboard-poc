using System.Text.Json;
using System.Text.Json.Serialization;

namespace DashboardPort.Features.Maintenance;

internal sealed class MaintenanceFixture
{
    private readonly IReadOnlyList<ServiceJob> jobs;
    private readonly Dictionary<string, ViewerProfile> viewers;

    internal DateOnly AsOf { get; }
    internal IReadOnlyDictionary<string, MaintenanceShop> Shops { get; }
    internal IReadOnlyDictionary<string, MaintenancePerson> People { get; }

    private MaintenanceFixture(Seed seed)
    {
        AsOf = seed.AsOf;
        Shops = Index(seed.Shops, shop => shop.Id);
        People = Index(seed.People, person => person.Id);
        viewers = Index(seed.Viewers, viewer => viewer.PersonId);
        jobs = seed.Jobs;
        foreach (var shop in Shops.Values)
        {
            RequireLabel(shop.DisplayName);
            _ = TimeZoneInfo.FindSystemTimeZoneById(shop.TimeZone);
        }
        foreach (var person in People.Values)
        {
            RequireLabel(person.DisplayName);
        }
        ValidateJobs(jobs, Shops, People);
        foreach (var viewer in viewers.Values)
        {
            if (
                !People.ContainsKey(viewer.PersonId)
                || viewer.AllowedShopIds.Any(id => !Shops.ContainsKey(id))
                || viewer.VisibleJobIdsByShop.Any(pair =>
                    !viewer.AllowedShopIds.Contains(pair.Key)
                    || pair.Value.Any(id =>
                        !jobs.Any(job => job.Id == id && job.ShopId == pair.Key)
                    )
                )
            )
            {
                throw new InvalidDataException(
                    "The fleet fixture contains an invalid viewer scope."
                );
            }
        }
    }

    internal static MaintenanceFixture Load(string path)
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
            Converters =
            {
                new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false),
            },
        };
        using var stream = File.OpenRead(path);
        return new MaintenanceFixture(
            JsonSerializer.Deserialize<Seed>(stream, options)
                ?? throw new InvalidDataException("The fleet fixture is empty.")
        );
    }

    internal MaintenanceScope? View(string viewerId, string shopId)
    {
        if (
            !viewers.TryGetValue(viewerId, out var profile)
            || !profile.AllowedShopIds.Contains(shopId)
            || !Shops.TryGetValue(shopId, out var shop)
        )
        {
            return null;
        }
        profile.VisibleJobIdsByShop.TryGetValue(shopId, out var visibleIds);
        var allowed = jobs.Where(job =>
                job.ShopId == shopId && (visibleIds is null || visibleIds.Contains(job.Id))
            )
            .ToArray();
        return new(shop, People[viewerId], allowed, People);
    }

    internal MaintenanceShop[] ShopsFor(string viewerId) =>
        viewers.TryGetValue(viewerId, out var profile)
            ? profile.AllowedShopIds.Select(id => Shops[id]).ToArray()
            : [];

    internal ServiceJob[] JobsForShop(string shopId) =>
        jobs.Where(job => job.ShopId == shopId).ToArray();

    internal static void ValidateJobs(
        IEnumerable<ServiceJob> jobs,
        IReadOnlyDictionary<string, MaintenanceShop> shops,
        IReadOnlyDictionary<string, MaintenancePerson> people
    )
    {
        var seen = new HashSet<(string Shop, string Id)>();
        foreach (var job in jobs)
        {
            RequireLabel(job.Id);
            RequireLabel(job.BikeId);
            RequireLabel(job.Title);
            if (!shops.ContainsKey(job.ShopId) || !seen.Add((job.ShopId, job.Id)))
            {
                throw new InvalidDataException(
                    "The fleet fixture has a duplicate or unscoped job."
                );
            }
            ValidatePerson(job.OwnerId, people);
            var prerequisites = new Dictionary<string, string[]>(StringComparer.Ordinal);
            foreach (var step in job.ChecklistSteps)
            {
                RequireLabel(step.Title);
                ValidatePerson(step.AssigneeId, people);
                AddChild(step.Id, step.PrerequisiteIds);
            }
            foreach (var order in job.PartsOrders)
            {
                RequireLabel(order.Title);
                ValidatePerson(order.AssigneeId, people);
                AddChild(order.Id, []);
            }
            var checking = new HashSet<string>();
            var checkedIds = new HashSet<string>();
            foreach (var id in prerequisites.Keys)
            {
                Visit(id);
            }

            void AddChild(string id, string[] dependencies)
            {
                RequireLabel(id);
                if (!prerequisites.TryAdd(id, dependencies))
                {
                    throw new InvalidDataException(
                        "The fleet fixture has duplicate child identifiers."
                    );
                }
            }

            void Visit(string id)
            {
                if (checkedIds.Contains(id))
                {
                    return;
                }
                if (!checking.Add(id) || !prerequisites.TryGetValue(id, out var dependencies))
                {
                    throw new InvalidDataException(
                        "The fleet fixture has a missing or cyclic prerequisite."
                    );
                }
                foreach (var prerequisite in dependencies)
                {
                    Visit(prerequisite);
                }
                checking.Remove(id);
                checkedIds.Add(id);
            }
        }
    }

    private static void ValidatePerson(
        string? id,
        IReadOnlyDictionary<string, MaintenancePerson> people
    )
    {
        if (id is not null && !people.ContainsKey(id))
        {
            throw new InvalidDataException("The fleet fixture refers to an unknown person.");
        }
    }

    private static void RequireLabel(string value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new InvalidDataException("The fleet fixture has a missing identifier or label.");
        }
    }

    private static Dictionary<string, T> Index<T>(IEnumerable<T> values, Func<T, string> key)
    {
        var result = new Dictionary<string, T>(StringComparer.Ordinal);
        foreach (var value in values)
        {
            var id = key(value);
            RequireLabel(id);
            if (!result.TryAdd(id, value))
            {
                throw new InvalidDataException("The fleet fixture has duplicate identifiers.");
            }
        }
        return result;
    }

    private sealed record Seed(
        DateOnly AsOf,
        MaintenanceShop[] Shops,
        MaintenancePerson[] People,
        ViewerProfile[] Viewers,
        ServiceJob[] Jobs
    );
}
