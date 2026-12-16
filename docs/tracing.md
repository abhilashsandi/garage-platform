# Tracing: following one page through every hop

One page is many calls: the app, the gateway, the screen service, the gateway again (the screen's own query), two teams' subgraphs, two services. When one is slow, a **trace** says which. A trace is a tree of **spans**, one per call, all sharing one trace id.

Open Jaeger at **http://127.0.0.1:16686** after `npm run docker:up`, choose the service `gateway`, and press Find Traces.

## How it works here

- **One header carries it.** Every hop reads the W3C `traceparent` header (`00-<trace id>-<span id>-01`), makes a span that is a child of it, and passes a new `traceparent` on. A call without the header starts a new trace.
- **The gateway answers `x-trace-id`.** Copy it from a response, then search Jaeger or the logs for it.
- **Spans** are made by `@garage/subgraph-kit` (`src/tracing.ts`): a server span for each call into the gateway, the screen service and the team subgraphs, and a client span for each call out (`callBackend`, and the screen service's own query through the gateway).
- **Logs carry the trace id.** A subgraph's log lines have `traceId`. A team's service prints one line a call with `traceId`, `status` and `ms` (`tracingMiddleware(name, { log: true })`).
- **The context is passed by hand**, as a string on the request, not through async hooks. It works the same in Express, Apollo and the gateway, and there is nothing hidden to debug.
- **No collector, no cost.** Without `OTEL_EXPORTER_OTLP_ENDPOINT` nothing is sent, but the ids still flow and show in the logs.

A page such as `vehicles.detail` makes a trace like this (copied from Jaeger, with the times of one run):

```text
gateway          POST /graphql                               124 ms   <- the app's call
└ screen-service   POST /graphql                             114 ms   <- screen(...)
  └ screen-service   screen query through the gateway         55 ms   <- the screen's own query
    └ gateway          POST /graphql                           53 ms
      ├ vehicles-graph   POST /graphql                         17 ms
      │ ├ vehicles-graph   GET /vehicles/:id                    7 ms   <- calls to the vehicles service
      │ ├ vehicles-graph   GET /vin/:id                         3 ms
      │ └ vehicles-graph   GET /drivers/:id                     7 ms
      └ upkeep-graph     POST /graphql                         17 ms
        ├ upkeep-graph     GET /recalls                         4 ms   <- calls to the upkeep service
        └ upkeep-graph     GET /requests                       13 ms
```

The same trace id is in the vehicles service's log lines for those three calls: `{"service":"vehicles-service","method":"GET","path":"/vehicles/v1","status":200,"ms":4,"traceId":"5ead3d58…"}`.

## What is not in the trace here, and why

A team's **service** (and its database) is on the team's private network, so the other teams' containers cannot reach it. For the same reason it cannot reach Jaeger. Its part is seen two ways: the client span in its subgraph (how long the call took, the status), and its own log line with the same trace id. On AWS the fix is a collector next to each service (below), not a shared network.

The web, studio and phone apps start no trace of their own yet. The gateway starts one.

## What to use on AWS

| Need | Use |
| --- | --- |
| The standard | **OpenTelemetry** for traces, metrics and logs, and **W3C Trace Context** between every hop. Nothing in the code names a vendor, so the collector decides where data goes |
| Collector | The **AWS Distro for OpenTelemetry (ADOT) collector**, as a sidecar in each ECS task (or one per cluster). It receives OTLP and sends traces to **AWS X-Ray** and metrics and logs to **CloudWatch** |
| In the services | The OpenTelemetry SDK with auto-instrumentation for HTTP, Express and the AWS SDK (this adds DynamoDB spans). The hand-made spans here are what it would do, written plainly |
| In the gateway | Hive Gateway's own OpenTelemetry support, for spans per subgraph request and per phase of the query |
| Sampling | Parent-based: follow the caller's decision. About 10 percent of normal traffic in production. At the collector, a **tail sampler** that keeps every trace with an error or a slow call (over about 1 second) |
| Metrics | Rate, errors and duration for each route at the gateway and each subgraph. Add the screen id as a label (`vehicles.detail`), never a person or a business: those labels grow without limit |
| Logs | JSON, one line a call, with `traceId`, `requestId`, the service and the status. The business is a field, a person's name is not |
| Privacy | Never put a token, a form value or a licence number in a span attribute. Allow a short list of attributes and have the collector drop the rest |
| The apps | The OpenTelemetry browser SDK, or CloudWatch RUM, sending `traceparent` on every call so a slow tap and the server's trace are one trace |

## Change it

- **Send to another collector:** set `OTEL_EXPORTER_OTLP_ENDPOINT` (an OTLP/HTTP address). Nothing else changes.
- **A new span:** `startClientSpan(name, parentTraceparent)` from `@garage/subgraph-kit`, then `span.end()`; pass `span.traceparent` in the header of the call.
- **A new team repo** gets all of this from the generator: the graph passes `trace: ctx.traceparent` to `callBackend`, and the service uses `tracingMiddleware`.

See also: [containers](containers.md), [the gateway and subgraphs](graphql-gateway-and-subgraphs.md).
