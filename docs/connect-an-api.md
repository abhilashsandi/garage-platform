# Connect an API

Your backend talks to outside services. Nothing else does.

1. **Pick the API.** The example uses two free ones that need no key: NHTSA's VIN decoder and recalls (`service/src/nhtsa.ts` in garage-vehicles, `service/src/server.ts` in garage-upkeep).
2. **Call it only from the stub or service**, with a time limit (a few seconds), and keep answers for a while (a day here).
3. **Map the answer** into your own names. Nobody upstream should see the outside service's field names. Check the shape: the outside service's answer can change.
4. **Plan for it being down.** Both stubs keep a recorded real answer and use it when the service cannot be reached (a VPN, no network), and say so (`recorded: true`). Set `NHTSA_OFFLINE=1` to force it, `NHTSA_DOWN=1` (upkeep) to make recalls fail, and see the page keep working with "Not available right now" where the recalls were.
5. **Expose it in your subgraph**, as a field a screen can ask for. A field that may fail is nullable, so the rest of the page still comes back.
6. **Use it in a screen** with a query. Publish. No deploy of the apps.

Test with recorded answers, never with the live service.

Watch for an outside service reading your input in its own way: a zip code once came back as a town in Estonia from another project. Give each adapter a test with a real recorded answer.
