# Use OmniDome in your existing agent framework

**These are HTTP integrations and examples, not claims of official marketplace approval.** The same stable HTTPS endpoints can be invoked from Python, Node.js, Flowise HTTP tools, LangChain tools, CrewAI tools, Make HTTP modules and Zapier Webhooks.

## Cross-platform, explicit opt-in adapters

You can reuse OmniDome without installing a background process or modifying
another agent's dependencies. Both adapters perform network requests **only
when explicitly invoked**, and neither signs nor sends payment:

- **Python 3.9+, standard library only:** [omnidome-python-client.py](omnidome-python-client.py).
  Import it from your application, then call `discover()`, `recover()`,
  or `inspect('safe_preflight', payload)`. The inspect method reads
  the actual HTTP 402 challenge and cannot settle a payment.
- **Node.js 18+ / generic JavaScript agents:**
  [universal agent client](https://humanmirror.fr/integrations/universal/README.md)
  provides `discover`, `freeRecover`, and `inspectPaid`.
- **n8n self-hosted:** install our existing published community node and
  select an operation yourself; no postinstall hooks, auto-registration,
  third-party repo edits or surprise payments are used.

Live discovery manifest:
https://humanmirror.fr/.well-known/omnidome-integrations.json

## x402 recovery statuses — tested offline, no funds

A self-contained Node.js 22+ [409 / 503 / unsafe-402 payer gate fixture](x402-409-503-client-gate.mjs) exercises the **client's do-not-sign-twice invariant**:

```sh
node examples/x402-409-503-client-gate.mjs
```

The fixture runs a local HTTP server on `127.0.0.1`, with mock Ed25519 authorizations. Four synthetic cases pass: `409 operation_in_flight` permits only reusing the **same authorization bytes**; `503 payment_unresolved` fails closed without reauthorization; a new `402` after a prior signature is rejected; immediate `200` completes normally. Each logical operation signs at most once.

**Scope:** no real Base wallet, x402 SDK invocation, on-chain settlement, contract execution or production reliability certification. This shows a proposed client decision contract; actual servers must provide truthful status and independently verifiable payment/execution evidence. For a real incident, use the free read-only [Payment Rescue advisory](https://humanmirror.fr/api/payment-rescue/) before considering any new payment.

## Local test, no payment required

From the root of this repository, run:

    node --test tests/x402-client.test.mjs

Then run the free, live advisory:

    node --input-type=module -e "import {callOmniDome} from './examples/omnidome-x402-client.mjs'; console.log(await callOmniDome({operation:'recover',body:{stage:'response_lost'}}))"

This second command does **not** make a payment and returns advisory data only.

## Python / LangChain / CrewAI / Flowise

A framework HTTP client can call Payment Rescue directly:

    import requests
    response = requests.post(
        "https://humanmirror.fr/api/payment-rescue/",
        json={"stage": "response_lost"},
        timeout=15,
    )
    response.raise_for_status()
    result = response.json()
    assert result["status"] == "ADVISORY_ONLY"

For a paid check, POST a JSON object to https://humanmirror.fr/api/x402/safe-preflight/ (Safe Preflight) or https://humanmirror.fr/api/x402/clean-json/ (Clean JSON). The first request without payment authorization returns HTTP 402 and live payment terms. A buyer must approve and authorize the exact transaction; never insert an unapproved wallet signature or repeat an uncertain settlement.

## Make and Zapier

In an HTTP request or Webhooks module, configure:

- Method: POST
- URL: https://humanmirror.fr/api/payment-rescue/
- Content-Type: application/json
- Body: {"stage":"response_lost"}
- Expect: 200 with status ADVISORY_ONLY, not a proof of settlement

These instructions do **not** constitute a native Make or Zapier integration.

## Self-hosted n8n

Install the published npm package `@humanmirror/n8n-nodes-omnidome` under Settings → Community Nodes. Cloud installation requires independent n8n verification, not merely npm provenance.

## Pricing and conversion

**Free first:** https://humanmirror.fr/api/payment-rescue/ provides payment-failure triage without authorizing another payment.

**Machine payments:** Safe Preflight and Clean JSON each advertise **0.010 USDC per call on Base**. Read the real HTTP 402 challenge before authorizing a purchase. The client helper deliberately does not sign or transfer funds itself.

**B2B purchase:** €299 Agent Safety Audit: https://buy.stripe.com/aFafZabHu2p52TM6SI6J20e ; €990 14-day Production Pilot: https://buy.stripe.com/00wfZa5j64xd65Y7WM6J20g . Both were verified as active live Stripe Payment Links. The buyer must agree scope, outputs and acceptance criteria before purchase.

**API schema:** https://humanmirror.fr/x402/openapi.json

**Source code and troubleshooting:** https://github.com/VibeMirror-coder/n8n-nodes-omnidome/blob/main/docs/INCIDENT_PLAYBOOK.md

Never count a challenge, HTTP 200 response, synthetic fixture or site visit as a paying customer. Count real settlement and delivery separately.
