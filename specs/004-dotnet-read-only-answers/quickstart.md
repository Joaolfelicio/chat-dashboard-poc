# Try read-only dashboard answers

Start the C# app using the [port quickstart](../002-dotnet-backend-port/quickstart.md)
and attach **Bike-share trips**.

1. Open **Filters**, choose **Market** departures and **Monday**, then apply.
   Browse to page three. Ask “How many rides are in this view?” and
   “What are the three longest trips in this view?”
2. The answers report 21 rides and rank trips #70, #69, and #522. Send
   “Open the second one.” Closing trip #69 restores the same page and rows.
3. Send “Show April trips from Union,” then ask “How many trips went from
   Market to Union in June?” The answer reports 14 trips from a separate
   query while the dashboard still shows April departures from Union.
4. Apply the June 1–30 date range with all other filters clear. Ask “Were
   there more trips on weekdays or weekends?” The answer reports 256
   weekday trips and 132 weekend trips.

[ReadOnlyAnswer.cs](../../backend-dotnet/Features/Assistant/Interpret/ReadOnly/ReadOnlyAnswer.cs)
runs the scoped operations. [FilterCriteria.cs](../../backend-dotnet/Features/Assistant/Interpret/FilterCriteria.cs)
applies explicit criteria to a temporary filter value. The
[trip interpreter](../../backend-dotnet/Features/Assistant/Interpret/TripInterpreter.cs)
resolves ranked references from the conversation's latest ranked IDs.

The shared [port suite](../../e2e/port/) verifies these answer shapes and checks
that answering and opening a ranked trip send no dashboard query in Chromium or
mobile-sized WebKit. This milestone uses synthetic data and the local parser.
