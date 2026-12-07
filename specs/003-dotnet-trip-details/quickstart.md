# Try the trip-details API slice

Start the C# app using the [port quickstart](../002-dotnet-backend-port/quickstart.md)
and attach **Bike-share trips**.

1. Use **Text match** to find `#984`. Open the row, close the detail view, and
   send “Open trip #984.” Both paths show the same 70-minute Market-to-Union trip.
2. Clear the filters. Send “Show June trips from Union” and browse to page two.
   Send “Open the trip from Market to Union that took 19 minutes.” The assistant
   opens trip #729. On close, page two still shows 60 June trips from Union.
3. Send “Open trip #99999,” then “Reopen that trip.” The missing ID returns
   the expected error. The reopen request uses the last successfully opened
   trip in that conversation.
4. Send “Open the trip with longest duration” from the June Union view. The
   assistant searches the complete filtered result and opens trip #612.

The [detail endpoint](../../backend-dotnet/Features/Trips/GetDetails/GetTripDetailsEndpoint.cs)
does the read by ID. The [trip interpreter](../../backend-dotnet/Features/Assistant/Interpret/TripInterpreter.cs)
resolves the request against a separate set of lookup criteria and proposes an
open-trip action. The dashboard query and trip lookup share the same filter
matching rules.

The [port checks](../../e2e/port/) assert the HTTP contract on both backends
and run the drawer flow in Chromium and mobile-sized WebKit.
