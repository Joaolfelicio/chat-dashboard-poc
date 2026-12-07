using System.Collections.Concurrent;

namespace DashboardPort.Features.Analytics.RecordInteraction;

internal enum RecordOutcome
{
    Recorded,
    Conflict,
    Unavailable,
}

internal interface IAdoptionStore
{
    Task<RecordOutcome> RecordAsync(AdoptionEvent interaction, CancellationToken cancellation);
}

internal sealed class MemoryAdoption : IAdoptionStore
{
    private readonly ConcurrentDictionary<Guid, AdoptionEvent> interactions = new();

    public Task<RecordOutcome> RecordAsync(
        AdoptionEvent interaction,
        CancellationToken cancellation
    )
    {
        var existing = interactions.GetOrAdd(interaction.InteractionId, interaction);
        return Task.FromResult(
            existing.SameMetadata(interaction) ? RecordOutcome.Recorded : RecordOutcome.Conflict
        );
    }

    internal object Report(string? from, string? to, Guid? session)
    {
        var withinWindow = interactions
            .Values.Where(interaction =>
                (from is null || string.CompareOrdinal(interaction.OccurredAt, from) >= 0)
                && (to is null || string.CompareOrdinal(interaction.OccurredAt, to) < 0)
                && (session is null || interaction.SessionId == session)
            )
            .ToArray();
        var ui = withinWindow.Where(interaction => interaction.Source == "ui").ToArray();
        var chat = withinWindow.Where(interaction => interaction.Source == "chat").ToArray();
        var activeSessions = withinWindow
            .Select(interaction => interaction.SessionId)
            .Distinct()
            .Count();
        var chatSessions = chat.Select(interaction => interaction.SessionId).Distinct().Count();
        return new
        {
            TotalInteractions = withinWindow.Length,
            BySource = new { Ui = ui.Length, Chat = chat.Length },
            BySourceAndAction = new { Ui = CountActions(ui), Chat = CountActions(chat) },
            ActiveSessions = activeSessions,
            ChatSessions = chatSessions,
            ChatInteractionShare = Share(chat.Length, withinWindow.Length),
            ChatSessionShare = Share(chatSessions, activeSessions),
            ChatFromSuggestion = chat.Count(interaction => interaction.FromSuggestion == true),
        };
    }

    private static Dictionary<string, int> CountActions(IEnumerable<AdoptionEvent> source) =>
        source
            .SelectMany(interaction => interaction.ActionKinds)
            .GroupBy(kind => kind)
            .ToDictionary(actions => actions.Key, actions => actions.Count());

    private static double? Share(int count, int total) => total == 0 ? null : (double)count / total;
}
