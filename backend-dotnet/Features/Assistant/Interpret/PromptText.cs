using System.Text.RegularExpressions;

namespace DashboardPort.Features.Assistant.Interpret;

internal static partial class PromptText
{
    internal const string QuotedText = """["“][^"”]*["”]|(?<!\w)['‘][^'’]*['’]""";

    [GeneratedRegex(QuotedText)]
    private static partial Regex Quotes();

    internal static string WithoutQuotedText(string message) => Quotes().Replace(message, " ");
}
