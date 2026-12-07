# Try dashboard chat actions

Start the C# app with the [port quickstart](../002-dotnet-backend-port/quickstart.md)
and attach **Bike-share trips**.

1. Send “Show weekend rides from downtown stations in June then sort by
   duration descending then go to page two.” The summary shows 62 trips
   and the first row on page two is trip #698.
2. Send “Switch to bars.” The trend changes shape and the current page
   stays visible.
3. Send “Keep everything except weekends.” June and downtown remain
   selected. The dashboard shows 186 trips and returns to page one.
4. Send “Sort by duration ascending, then show trips from Market to
   Unknown.” The assistant asks for clarification and the dashboard
   keeps its previous sort and filters.

[DashboardActionInterpreter.cs](../../backend-dotnet/Features/Assistant/Interpret/DashboardActions/DashboardActionInterpreter.cs)
plans each clause against a tentative query. [FilterEdit.cs](../../backend-dotnet/Features/Assistant/Interpret/DashboardActions/FilterEdit.cs)
turns the supported criteria into a partial patch, including null values for
clears. React applies the resulting action sequence and commits after its reads
succeed. Filter edits refresh summaries. Pure table changes reuse them.

The [port suite](../../e2e/port/) checks exact action proposals against both
backends and the compound demo on desktop Chromium and mobile-sized WebKit.
This milestone uses the C# local interpreter and synthetic data.
