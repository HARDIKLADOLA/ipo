# IPO Radar registrar coverage

IPO Radar combines registrar issue catalogues with the registrar named in the official offer document. A catalogue match is useful for an allotment lookup, but it is not proof that a PAN was applied.

## Current automated integrations

| Registrar | Issue discovery | Automatic PAN lookup | Safe fallback |
|---|---|---|---|
| KFin Technologies | Live catalogue | Implemented | Unknown response stays unverified |
| MUFG Intime (Link Intime) | Live catalogue | Implemented | Empty record is treated as no application only where the portal response is valid |
| Bigshare Services | Live catalogue with host mirrors | Attempted without CAPTCHA solving | CAPTCHA, rate limit or changed response becomes lookup_failed |
| Skyline Financial Services | Live catalogue | Implemented; validate against current portal | Unknown response stays unverified |
| Purva Sharegistry | Live catalogue | Implemented; validate redirects and session cookies | Unknown response stays unverified |
| Maashitla Securities | Live catalogue | Implemented | HTTP 404 is interpreted according to its documented no-record response |
| Integrated Registry | Official portal listed | Manual only | CAPTCHA / unverified request contract |
| Cameo Corporate Services | Official portal listed | Manual only | CAPTCHA |
| MAS Services | Official portal listed | Manual only | No verified automated contract |
| Mudra RTA | Official portal listed | Manual only | No verified automated contract |
| Alankit Assignments | Official portal listed | Manual only | No verified automated contract |
| Other small RTAs | Official offer-document detection | Manual only | Official portal / exchange fallback |

## Resolution order

1. Match the IPO name against an official SEBI offer document and extract its Registrar to the Issue/Offer section.
2. Cross-check the name against live registrar catalogues.
3. Use the registrar-specific client/issue ID from that registrar's catalogue for a lookup.
4. If no safe, verified lookup contract exists, show the official portal link. Never convert a CAPTCHA, outage, empty malformed response or parser error into not allotted.

## Important limits

There is no single public API that guarantees allotment results for every Indian IPO. A registrar may not publish an issue in its dropdown until allotment is declared. Some portals require CAPTCHA, account login, or application details. Exchange pages can also require CAPTCHA or registration. Accordingly, all IPOs means the system attempts to identify the registrar for every IPO in the site's feed; it does not promise unattended PAN lookup for every registrar.

## Upstream research

The adapter interface, catalogue isolation, retry/cache approach and registrar response handling were informed by the MIT-licensed [IPO Desk](https://github.com/deba608/IPO_Desk) project. Registrar request contracts were checked against each registrar's public status portal and other published open-source research. IPO Radar's Supabase implementation is adapted to its own encrypted PAN vault and server-side authorization flow.
