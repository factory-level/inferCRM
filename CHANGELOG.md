# Changelog

## [1.17.0](https://github.com/factory-level/inferCRM/compare/v1.16.0...v1.17.0) (2026-12-27)


### Features

* **agent:** bind the agents to the InferEval capture package (FAC-451) ([76361c0](https://github.com/factory-level/inferCRM/commit/76361c0cb78689ebe50a433c632e9ddffcd2c46e))
* **agent:** capture agent runs through @inferlab/infereval-capture (FAC-451) ([66a67b0](https://github.com/factory-level/inferCRM/commit/66a67b03666eb182243937fce1f2328e091e39a6))
* **agent:** record AgentAction outcomes through the canonical action methods (FAC-451) ([3aeaca1](https://github.com/factory-level/inferCRM/commit/3aeaca1236e6ef7ad387ca3b330abea8e0882414))
* **agent:** record model usage, answering model and price on every model call (FAC-451) ([220c2fb](https://github.com/factory-level/inferCRM/commit/220c2fbea582bec77d9bd79a3af54cab66b805fe))
* **agent:** turn the CRM agent off unless CRM_AGENT_ENABLED=1 ([#37](https://github.com/factory-level/inferCRM/issues/37)) ([5d5194a](https://github.com/factory-level/inferCRM/commit/5d5194a441538622f91082b52d5ba11bd44f9aca))
* **agent:** use host AI subscriptions in local suite CRM ([#23](https://github.com/factory-level/inferCRM/issues/23)) ([cdc5964](https://github.com/factory-level/inferCRM/commit/cdc5964eceb522355f6314449644876195eefe00))
* **api:** accept InferOps delegations as bearer tokens on the REST bridge (ADR 0052 D3) ([#38](https://github.com/factory-level/inferCRM/issues/38)) ([9cae405](https://github.com/factory-level/inferCRM/commit/9cae405d740e4be158ec1d2c6739a3c7e5347e93))
* **api:** filter the deal list by company, and give a company's detail its last activity ([#39](https://github.com/factory-level/inferCRM/issues/39)) ([76f4994](https://github.com/factory-level/inferCRM/commit/76f49945bf109acfaa90a230d5d1c3cfa9cad6d4))
* **api:** give records a revision, and refuse a stale update with 412 ([#42](https://github.com/factory-level/inferCRM/issues/42)) ([19207c5](https://github.com/factory-level/inferCRM/commit/19207c51eacaf628cf724faaf8d516bd87ee14df))
* **api:** honour Idempotency-Key on delegated REST writes ([#41](https://github.com/factory-level/inferCRM/issues/41)) ([f14280e](https://github.com/factory-level/inferCRM/commit/f14280e0abdd19bebc6594e5a1bf97884b423665))
* **app:** adopt Neo design system and EvilCharts ([#262](https://github.com/factory-level/inferCRM/issues/262)) ([ee56599](https://github.com/factory-level/inferCRM/commit/ee56599a09f2425e82e185da8d49bf1d8ab7386d))
* **app:** clarify the CRM landing page, sign-in and workspace navigation ([#24](https://github.com/factory-level/inferCRM/issues/24)) ([c8f94a2](https://github.com/factory-level/inferCRM/commit/c8f94a2ef3c0fb31c995bd3d14e5651687e6c743))
* **app:** keep company and project context across CRM workspaces ([#46](https://github.com/factory-level/inferCRM/issues/46)) ([4bdbe8d](https://github.com/factory-level/inferCRM/commit/4bdbe8d31c7a8ca414a6b62e51cabf81fa098552))
* **companies:** create takes a description, city and source ([#18](https://github.com/factory-level/inferCRM/issues/18)) ([45881a1](https://github.com/factory-level/inferCRM/commit/45881a191a2a1a811651a2dd090bf399619fd323))
* **contacts:** scope primary contact reads and deliver assignment changes to paired workspaces ([#47](https://github.com/factory-level/inferCRM/issues/47)) ([f4b90fb](https://github.com/factory-level/inferCRM/commit/f4b90fbceed074077805128ef7efb70181dd6304))
* csv company import ([#253](https://github.com/factory-level/inferCRM/issues/253)) ([81afb5f](https://github.com/factory-level/inferCRM/commit/81afb5fe7f6ef8c43a1d0c70284e14bdae88b395))
* customer contacts with per-instance groups (FAC-425) ([#15](https://github.com/factory-level/inferCRM/issues/15)) ([8e2c0e6](https://github.com/factory-level/inferCRM/commit/8e2c0e6bfdd2d3bdc430b589734aeab370a4f0f9))
* **deals:** search deals by created range ([#17](https://github.com/factory-level/inferCRM/issues/17)) ([5731045](https://github.com/factory-level/inferCRM/commit/57310453d31dd058613ce57eb7cf746a93b6fb0f))
* external links from InferOps work to CRM records ([#13](https://github.com/factory-level/inferCRM/issues/13)) ([923fbb5](https://github.com/factory-level/inferCRM/commit/923fbb50863696dd915c49c18300391c9a54b9ad))
* **facts:** move the facts, evidence and name rules into @crm/facts ([#44](https://github.com/factory-level/inferCRM/issues/44)) ([8cc054c](https://github.com/factory-level/inferCRM/commit/8cc054c829556be242653d25a1484d49b8092e9e))
* **facts:** move the facts, evidence and name rules into @crm/facts ([#45](https://github.com/factory-level/inferCRM/issues/45)) ([0b9d6ab](https://github.com/factory-level/inferCRM/commit/0b9d6ab225cf1261b040eeeb7b0bf087e149a470))
* five product suite ([#11](https://github.com/factory-level/inferCRM/issues/11)) ([d595365](https://github.com/factory-level/inferCRM/commit/d5953651597a6b0e1b7ebf6b431d00a906e35971))
* **inferops:** show and switch the active Space from the CRM (FAC-439) ([#21](https://github.com/factory-level/inferCRM/issues/21)) ([042e928](https://github.com/factory-level/inferCRM/commit/042e9281c939b414d5aecd080d625012004497fd))
* rebuild tasks page ([#257](https://github.com/factory-level/inferCRM/issues/257)) ([711c909](https://github.com/factory-level/inferCRM/commit/711c909cf016e738c5b2e9418310485ad67bee47))
* **release:** build and publish the CRM image from inferCRM (FAC-470) ([#25](https://github.com/factory-level/inferCRM/issues/25)) ([9d987cd](https://github.com/factory-level/inferCRM/commit/9d987cd123585cc2467f8e89b354bb6d9a98a7a8))
* **work:** add a Refine Core app on a mock InferOps API, and a local dev mode ([#1](https://github.com/factory-level/inferCRM/issues/1)) ([e3e1f86](https://github.com/factory-level/inferCRM/commit/e3e1f867b96626f2c35e024f8e1515640d298ec6))


### Fixes

* **api:** add one-click local session login ([#249](https://github.com/factory-level/inferCRM/issues/249)) ([5699b1c](https://github.com/factory-level/inferCRM/commit/5699b1c80baed0d9440fe0563c94fcf4604a4d2a))
* **app:** an empty detail field says so instead of showing its input hint (FAC-437) ([#20](https://github.com/factory-level/inferCRM/issues/20)) ([9a10df3](https://github.com/factory-level/inferCRM/commit/9a10df35f11da1c3033e145c1df7013003644523))
* **app:** declare the @carbon/icons-react dependency ([#26](https://github.com/factory-level/inferCRM/issues/26)) ([71462e0](https://github.com/factory-level/inferCRM/commit/71462e0aa98a663f196e0740ed63b3a88cbf4a0b))
* **app:** inherit build environment variables ([#251](https://github.com/factory-level/inferCRM/issues/251)) ([0f0b928](https://github.com/factory-level/inferCRM/commit/0f0b92842b94a7d8a7a18649621da96f42de480a))
* **auth:** admit pipeline stages and the enrichment queue for InferOps sessions (FAC-436) ([#19](https://github.com/factory-level/inferCRM/issues/19)) ([ad9fd48](https://github.com/factory-level/inferCRM/commit/ad9fd4887b456fb25471b618adb66394c23019e1))
* **auth:** separate Google chooser hints from access ([#252](https://github.com/factory-level/inferCRM/issues/252)) ([2bd8282](https://github.com/factory-level/inferCRM/commit/2bd82826019d3b534c9454a2a993875404c600c0))
* **deps:** bump dompurify, fast-xml-parser and ws past their advisories ([#12](https://github.com/factory-level/inferCRM/issues/12)) ([dcb54be](https://github.com/factory-level/inferCRM/commit/dcb54bea368f875fe539122f7d8cdfb671cda843))
* **deps:** pin cross-spawn 7.1.1 past GHSA-w3gc-668g-rf8f ([#14](https://github.com/factory-level/inferCRM/issues/14)) ([7ba3a85](https://github.com/factory-level/inferCRM/commit/7ba3a859c633ae97e9afacc35a9b52bad63b1e4b))
* **deps:** resolve vite peers to the patched vite-plus core (GHSA-p4f5-76q4-ffq7) ([#33](https://github.com/factory-level/inferCRM/issues/33)) ([a7942c5](https://github.com/factory-level/inferCRM/commit/a7942c5ae1c08c1449ee7e6c5e133bc2312ad685))
* **deps:** take the patched semver 7.8.6 and 6.3.2 (GHSA-rfgr-cjwv-66j6) ([#29](https://github.com/factory-level/inferCRM/issues/29)) ([3d52fc5](https://github.com/factory-level/inferCRM/commit/3d52fc50235b5ea1699c6457022f45790b445530))
* **enrichment:** the queue lists and counts only enrichment tasks (FAC-436) ([#22](https://github.com/factory-level/inferCRM/issues/22)) ([c144320](https://github.com/factory-level/inferCRM/commit/c144320dccc40d5ce0559a5295a71c2c0f8dd8fa))
* preserve durable builder input requests ([#255](https://github.com/factory-level/inferCRM/issues/255)) ([84812f9](https://github.com/factory-level/inferCRM/commit/84812f96e4f4618d337871c051411da8e24d1df8))
* **ui:** complete token field states ([#256](https://github.com/factory-level/inferCRM/issues/256)) ([50f53bc](https://github.com/factory-level/inferCRM/commit/50f53bcb74b883ac38ef3eeda0362bd0495f4026))
* update vulnerable dependencies ([#250](https://github.com/factory-level/inferCRM/issues/250)) ([70914bf](https://github.com/factory-level/inferCRM/commit/70914bfe5322a449a3f14bcd0015a3247b7c478a))


### Refactors

* **facts:** move the facts, evidence and name rules into @crm/facts ([#43](https://github.com/factory-level/inferCRM/issues/43)) ([061ff94](https://github.com/factory-level/inferCRM/commit/061ff948b823bf240467bee70d07b8aaf985912b))


### Documentation

* **agent:** bind the agents to the InferEval capture package (FAC-451) ([8ef5650](https://github.com/factory-level/inferCRM/commit/8ef5650e4c0e27cb1ee8b35a26e892f75755d8ad))
* **agent:** record the published capture package (FAC-451) ([b1b3c9e](https://github.com/factory-level/inferCRM/commit/b1b3c9eac94a77a43842355265f0857b63784622))
* bound agent knowledge retrieval ([#254](https://github.com/factory-level/inferCRM/issues/254)) ([9cf3997](https://github.com/factory-level/inferCRM/commit/9cf3997403b77223b1c6b9df81f2031124d3ab20))

## [1.16.0](https://github.com/trycompai/crm/compare/v1.15.3...v1.16.0) (2026-10-22)


### Features

* add reviewed MCP integrations ([#245](https://github.com/trycompai/crm/issues/245)) ([ce278b0](https://github.com/trycompai/crm/commit/ce278b08a145394c8d6af0af910ba0edfd35fc44))


### Fixes

* update vulnerable dependencies and checks ([#243](https://github.com/trycompai/crm/issues/243)) ([09df0ed](https://github.com/trycompai/crm/commit/09df0ed5ea1bf8e14df4cb7a0416d8c4a87a9336))


### Documentation

* remove median task workflow and document branching from main ([#196](https://github.com/trycompai/crm/issues/196)) ([f655085](https://github.com/trycompai/crm/commit/f6550854d6311487d670d6ee1708f6e3ce7d6884))

## [1.15.3](https://github.com/trycompai/crm/compare/v1.15.2...v1.15.3) (2026-08-21)


### Fixes

* **app:** prevent url param collision between fields sheet and table filter ([#175](https://github.com/trycompai/crm/issues/175)) ([1cebe1e](https://github.com/trycompai/crm/commit/1cebe1e5b3087007c4eac8b18add38ff9e8dd69b))
* stop a finished enrichment reading as failed ([#173](https://github.com/trycompai/crm/issues/173)) ([2946580](https://github.com/trycompai/crm/commit/2946580afdd43419ce08165a0d55ba9d084c554e))

## [1.15.2](https://github.com/trycompai/crm/compare/v1.15.1...v1.15.2) (2026-08-20)


### Documentation

* **api:** explain runtime openapi document and vendoring rules ([#170](https://github.com/trycompai/crm/issues/170)) ([630f2c9](https://github.com/trycompai/crm/commit/630f2c9f375b5ae084ed708d21bcdb563c774a4f))

## [1.15.1](https://github.com/trycompai/crm/compare/v1.15.0...v1.15.1) (2026-08-20)


### Fixes

* **api:** serve openapi.json and bundle swagger deps in function build ([#166](https://github.com/trycompai/crm/issues/166)) ([7ea4f37](https://github.com/trycompai/crm/commit/7ea4f37cd65e93d62d3977e08a0df476b3aa4479))

## [1.15.0](https://github.com/trycompai/crm/compare/v1.14.0...v1.15.0) (2026-08-20)


### Features

* **agent:** scope field backfill tasks to records missing values ([#163](https://github.com/trycompai/crm/issues/163)) ([3be7bbd](https://github.com/trycompai/crm/commit/3be7bbd69fe8b814ee2599a29b33e73f02a66245))

## [1.14.0](https://github.com/trycompai/crm/compare/v1.13.0...v1.14.0) (2026-08-18)


### Features

* **agent:** read people from Context.dev instead of RapidAPI (CMP-86) ([#158](https://github.com/trycompai/crm/issues/158)) ([7b9288b](https://github.com/trycompai/crm/commit/7b9288b024f870fe5cb48b642255ebca645c261b))
* enrichment queue widget (CMP-92) ([#159](https://github.com/trycompai/crm/issues/159)) ([5e11482](https://github.com/trycompai/crm/commit/5e11482bee237d94a6eca8dfecbe6e7850df9c7a))
* page the enrichment queue (CMP-92) ([#160](https://github.com/trycompai/crm/issues/160)) ([8c1abb1](https://github.com/trycompai/crm/commit/8c1abb14f4a60e0f9232914958869acccd610f71))


### Fixes

* unblock the test suite and actually install the git hooks (CMP-83) ([#152](https://github.com/trycompai/crm/issues/152)) ([652135b](https://github.com/trycompai/crm/commit/652135be27e9c3e22c06e4d6cfb47746f5c6c9c1))


### Refactors

* clear anti-slop type assertions and conditional object spreads (CMP-81) ([#146](https://github.com/trycompai/crm/issues/146)) ([bfd4dad](https://github.com/trycompai/crm/commit/bfd4dadfd1df44566676902a2477bfa112ca1413))
* parse every remaining I/O boundary into a domain type (CMP-82) ([#151](https://github.com/trycompai/crm/issues/151)) ([3fb9922](https://github.com/trycompai/crm/commit/3fb9922b63aae5e97518d6712037e70b21899a76))


### Documentation

* propose an i18n layer ([#143](https://github.com/trycompai/crm/issues/143)) ([64440c6](https://github.com/trycompai/crm/commit/64440c6827394af69659a1d0205574a6726868a8))

## [1.13.0](https://github.com/trycompai/crm/compare/v1.12.0...v1.13.0) (2026-08-12)


### Features

* **app:** search company dropdowns instead of scrolling them ([#125](https://github.com/trycompai/crm/issues/125)) ([3b558a8](https://github.com/trycompai/crm/commit/3b558a82155d556aa4ff2860121ddf314e2ae88c))


### Fixes

* **agent:** let the assistant chat read the deal list it is told to use (CMP-77) ([#139](https://github.com/trycompai/crm/issues/139)) ([e86a0fb](https://github.com/trycompai/crm/commit/e86a0fbe4076ec3ead43f9ab24c3ac805070819a))
* **app:** show select field values in record tables ([#133](https://github.com/trycompai/crm/issues/133)) ([1d89b43](https://github.com/trycompai/crm/commit/1d89b43e2d0ad376970be09f9446f1903203ec09))

## [1.12.0](https://github.com/trycompai/crm/compare/v1.11.0...v1.12.0) (2026-08-11)


### Features

* edit a deployed agent, and show what Slack actually granted (CMP-77) ([#109](https://github.com/trycompai/crm/issues/109)) ([76b443a](https://github.com/trycompai/crm/commit/76b443ae4fe2567c5c5e51465a82db5faa1f3e62))

## [1.11.0](https://github.com/trycompai/crm/compare/v1.10.0...v1.11.0) (2026-08-11)


### Features

* **app:** copy the tracking snippet for the selected install method ([#128](https://github.com/trycompai/crm/issues/128)) ([30e0137](https://github.com/trycompai/crm/commit/30e01377781559375c3a58ada50b63016dea7d57))

## [1.10.0](https://github.com/trycompai/crm/compare/v1.9.0...v1.10.0) (2026-08-11)


### Features

* **tracking:** support installing the tracking tag via Google Tag Manager ([#124](https://github.com/trycompai/crm/issues/124)) ([2d8129c](https://github.com/trycompai/crm/commit/2d8129ccdd75ca2630289f4bf0cacd04505150b3))

## [1.9.0](https://github.com/trycompai/crm/compare/v1.8.2...v1.9.0) (2026-08-11)


### Features

* **agent:** stop suggesting a URL that already matches the field ([#120](https://github.com/trycompai/crm/issues/120)) ([ed43055](https://github.com/trycompai/crm/commit/ed43055be2885a2de29f16374b07b3e077cace22))

## [1.8.2](https://github.com/trycompai/crm/compare/v1.8.1...v1.8.2) (2026-08-11)


### Fixes

* **agent:** fill blank fields on the dispatch tick instead of sign-in ([#117](https://github.com/trycompai/crm/issues/117)) ([9660952](https://github.com/trycompai/crm/commit/96609529f9f7be27441a88267a05e9a6c8f9c23c))

## [1.8.1](https://github.com/trycompai/crm/compare/v1.8.0...v1.8.1) (2026-08-11)


### Fixes

* **ci:** ship releases by opening a pull request into release ([#114](https://github.com/trycompai/crm/issues/114)) ([924060b](https://github.com/trycompai/crm/commit/924060bac114d7fba6681c6b1b2f38de19f36440))

## [1.8.0](https://github.com/trycompai/crm/compare/v1.7.0...v1.8.0) (2026-08-11)


### Features

* **agent:** apply sourced facts to empty fields automatically ([#112](https://github.com/trycompai/crm/issues/112)) ([0342c8e](https://github.com/trycompai/crm/commit/0342c8ee62561c8df1db16644c2b049617c908a0))

## [1.7.0](https://github.com/trycompai/crm/compare/v1.6.1...v1.7.0) (2026-08-11)


### Features

* **db:** add peek script for inspecting database contents ([#110](https://github.com/trycompai/crm/issues/110)) ([acae8ec](https://github.com/trycompai/crm/commit/acae8ec1ab29851ec66a8a1e8e89672bef6e7eca))

## [1.6.1](https://github.com/trycompai/crm/compare/v1.6.0...v1.6.1) (2026-08-11)


### Fixes

* **ci:** fall back to the pushed commit when release-please reports no sha ([d1efd97](https://github.com/trycompai/crm/commit/d1efd9730570730fc569d124f2c74559d47fe790))
* **ci:** make a release one pull request instead of two ([206c746](https://github.com/trycompai/crm/commit/206c7461e75ee4827960ec07a02843d107514f20))

## [1.6.0](https://github.com/trycompai/crm/compare/v1.5.1...v1.6.0) (2026-08-11)


### Features

* **tracking:** add website tracking with form capture and attribution ([e050ff9](https://github.com/trycompai/crm/commit/e050ff9cd62897880da6cceebe765d51aef8f723))


### Fixes

* **ci:** make the release guard reject only genuinely untagged pull requests ([#105](https://github.com/trycompai/crm/issues/105)) ([815a832](https://github.com/trycompai/crm/commit/815a832fbefe4c96ad15cee1679be116e590e132))
* **ci:** stop the auto-titler downgrading a release ([8a1e390](https://github.com/trycompai/crm/commit/8a1e3901ec5e6eeca13b0b0af4c3edbc0e57736d))

## [1.5.1](https://github.com/trycompai/crm/compare/v1.5.0...v1.5.1) (2026-08-08)


### Fixes

* **api:** warn when the deployed schema does not match schema.prisma ([#88](https://github.com/trycompai/crm/issues/88)) ([f445c68](https://github.com/trycompai/crm/commit/f445c68a815ad1635498591daa494d18d9508ccf))

## [1.5.0](https://github.com/trycompai/crm/compare/v1.4.0...v1.5.0) (2026-08-08)


### Features

* **agent:** bound agent builder retries and improve chat scrolling ([#89](https://github.com/trycompai/crm/issues/89)) ([7780f81](https://github.com/trycompai/crm/commit/7780f81a219813fcf54e6b5dd612a7d40e31d32b))


### Fixes

* **agent:** declare granted write actions in draft access summary ([#93](https://github.com/trycompai/crm/issues/93)) ([ad4f9f3](https://github.com/trycompai/crm/commit/ad4f9f31c81fd6bdad89abb6adb5a208d51c19ed))
* **app:** render agent transcript chronologically with anchored tool results ([#92](https://github.com/trycompai/crm/issues/92)) ([0e68e45](https://github.com/trycompai/crm/commit/0e68e45909182c875ea58ba18fb89d9a87032e11))

## [1.4.0](https://github.com/trycompai/crm/compare/v1.3.0...v1.4.0) (2026-08-07)


### Features

* **agent:** CMP-1 add sandboxed builder and runner runtimes ([#60](https://github.com/trycompai/crm/issues/60)) ([d033dbf](https://github.com/trycompai/crm/commit/d033dbf0a0bc966499454a402219b65130b6397a))
* **app:** CMP-12 review agent drafts before deployment ([#63](https://github.com/trycompai/crm/issues/63)) ([51a4a11](https://github.com/trycompai/crm/commit/51a4a118432863980c88dc0f7c0d9e56aa4462ae))
* **app:** CMP-46 add the private agent builder workspace ([#62](https://github.com/trycompai/crm/issues/62)) ([f64c88f](https://github.com/trycompai/crm/commit/f64c88fe9d3e1a72e67e630f01817f75cfddaedd))
* **app:** CMP-47 add inline composer context ([57336ab](https://github.com/trycompai/crm/commit/57336abc2cc5d599aa1467bae0345482ac3de1d5))
* **db:** CMP-1 persist durable custom agents ([#67](https://github.com/trycompai/crm/issues/67)) ([4e79f83](https://github.com/trycompai/crm/commit/4e79f837dba6654806a1d3f99632ec34343a2b6d))


### Fixes

* **app:** CMP-47 consolidate agent builder presentation ([#64](https://github.com/trycompai/crm/issues/64)) ([1809d27](https://github.com/trycompai/crm/commit/1809d277c31f64b2ea3dd44615175b47bcbbda34))
* **app:** move chat beneath overview in icon rail ([#83](https://github.com/trycompai/crm/issues/83)) ([b63497d](https://github.com/trycompai/crm/commit/b63497d07c5c33d119b9d759c81341e422afd8cd))
* **ci:** tag releases automatically and keep previews off the production schema ([#82](https://github.com/trycompai/crm/issues/82)) ([6078a84](https://github.com/trycompai/crm/commit/6078a84b4fa435914f77601dc2c6e67c28de4bc3))


### Refactors

* **app:** CMP-59 harden CRM UI foundations ([#61](https://github.com/trycompai/crm/issues/61)) ([d8123e6](https://github.com/trycompai/crm/commit/d8123e6dd6a02986d0a9211c68dfaa110cdc0901))

## [1.3.0](https://github.com/trycompai/crm/compare/v1.2.0...v1.3.0) (2026-08-07)


### Features

* **api:** add microsoft sign-in and outlook mailbox sync ([#73](https://github.com/trycompai/crm/issues/73)) ([2a0062f](https://github.com/trycompai/crm/commit/2a0062fb76ffdaa5bbbb3848a5573b8b53cd0036))
* **api:** enhance email domain handling with machine address detection ([70d7e84](https://github.com/trycompai/crm/commit/70d7e84b6532a45fae8cdf98e73aa3f19ff39fbb))
* **api:** enhance onboarding and research key handling ([f1d1332](https://github.com/trycompai/crm/commit/f1d133213042573672fc0a1d819290221eb686a1))
* **api:** implement Context.dev key verification and enhance capabil… ([d42a04e](https://github.com/trycompai/crm/commit/d42a04ec0d2a3d1d35839e8958ad01e12e8f0de0))
* **api:** implement Context.dev key verification and enhance capabilities handling ([5ca4eae](https://github.com/trycompai/crm/commit/5ca4eae9871615bfbffededaceeca2a9e4598348))
* **api:** implement delete functionality for companies, contacts, an… ([96bf31b](https://github.com/trycompai/crm/commit/96bf31b72d0c8d8931d124e8670e2fc02601f830))
* **api:** implement delete functionality for companies, contacts, and deals ([4457f73](https://github.com/trycompai/crm/commit/4457f7348a222ef32d34dedb74c75202c50a01a1))
* **app:** add dashboard and overview components for enhanced user experience ([181bd28](https://github.com/trycompai/crm/commit/181bd28b016c1abacaeec3cf3581e76011af6152))
* **brand-mapping:** introduce fillable function and enhance brand update logic ([aad5945](https://github.com/trycompai/crm/commit/aad59457baca4d99fcb0e693e86623c593fccae7))
* **landing:** enhance agent section and footer for improved layout and user engagement ([ad4ceaa](https://github.com/trycompai/crm/commit/ad4ceaa9abec8eb5a829a2c6d8553614441e3519))
* **proxy:** implement marketing flag for landing page visibility ([81a36d6](https://github.com/trycompai/crm/commit/81a36d66da79564a01a68af43c8639bfd676bdfd))
* **seo-audit:** add SEO audit skill and related resources ([f266040](https://github.com/trycompai/crm/commit/f266040348e91c689170be5d459fe8a9dbf5df64))
* **turbo:** update test dependencies and document workspace behavior ([6d2e6e4](https://github.com/trycompai/crm/commit/6d2e6e445c0618fb73f30f161767f52b647064b3))


### Fixes

* **app:** generate route types before type checking ([03d4069](https://github.com/trycompai/crm/commit/03d406976cc0a15601b53516a3041c27606489ed))
* **proxy:** refine redirect logic for sign-in path ([73875f0](https://github.com/trycompai/crm/commit/73875f0cc22852a035a4f832beb3ced6d111decd))
* **proxy:** update redirect logic for signed-out users ([8871e49](https://github.com/trycompai/crm/commit/8871e49d153db694933537a6ac28219d7761478b))


### Refactors

* **api:** enhance deletion logic and activity stamp handling ([68f6014](https://github.com/trycompai/crm/commit/68f6014eeb68b3fe863fd81e7cb266e2a309d4d0))
* **api:** improve email normalization and enhance record deletion handling ([277afef](https://github.com/trycompai/crm/commit/277afef311bd0aa3f48443046052d588c912d673))
* **api:** update record deletion tests and enhance agent task handling ([82694a6](https://github.com/trycompai/crm/commit/82694a6c4a3b9774e672207e9ca9f413c96dd9fe))
* **landing:** remove unused Link imports from agent and capabili… ([e2a5a7f](https://github.com/trycompai/crm/commit/e2a5a7fc8dd42bdb210e4b1ea851ebde46195392))
* **landing:** remove unused Link imports from agent and capabilities sections ([66213dd](https://github.com/trycompai/crm/commit/66213dd2dec88954a831771ccb087f78ce7d7e20))
* **landing:** replace Link components with divs for improved layout consistency ([79749f5](https://github.com/trycompai/crm/commit/79749f5e0f760a7d8ceacac6a02e5c30e1d9d2e1))
* **proxy:** streamline onboarding and research gate handling ([a189eab](https://github.com/trycompai/crm/commit/a189eab99a74e574ca95df8648d58c9109bad0e1))
* **proxy:** streamline onboarding and research gate handling ([14cb932](https://github.com/trycompai/crm/commit/14cb93285600164f61834126098ad7d507141f82))


### Documentation

* **env:** document landing page behavior based on IS_MARKETING flag ([bde4fd5](https://github.com/trycompai/crm/commit/bde4fd55aeb848f3fb7b4ee207f12c5bf37c7866))
* **env:** update .env.example and api.md to clarify marketing flag usage ([34900ae](https://github.com/trycompai/crm/commit/34900ae78faa490f0bbe6fc8d9a2fc742f7dd959))
* **README:** add stars badge for project visibility ([4dd7e90](https://github.com/trycompai/crm/commit/4dd7e90632d98911c5a4531848ef6bdf9626eb19))
* **README:** align images for better presentation in the README ([a075794](https://github.com/trycompai/crm/commit/a075794975b2beef2cdab16cf11e38b5d0bd3423))
* **README:** remove duplicate stars badge and improve project visibility ([96173a1](https://github.com/trycompai/crm/commit/96173a1ebb6f37167cac443a4f508ef7f15433cb))
* **README:** update stars badge positioning for improved visibility ([b48268e](https://github.com/trycompai/crm/commit/b48268e18cf93686006a7d57ee31918fb41c8ecb))

## [1.2.0](https://github.com/trycompai/crm/compare/v1.1.0...v1.2.0) (2026-08-07)


### Features

* **api:** add microsoft sign-in and outlook mailbox sync ([#73](https://github.com/trycompai/crm/issues/73)) ([2a0062f](https://github.com/trycompai/crm/commit/2a0062fb76ffdaa5bbbb3848a5573b8b53cd0036))

## [1.1.0](https://github.com/trycompai/crm/compare/v1.0.0...v1.1.0) (2026-08-06)


### Features

* **api:** enhance email domain handling with machine address detection ([70d7e84](https://github.com/trycompai/crm/commit/70d7e84b6532a45fae8cdf98e73aa3f19ff39fbb))
* **api:** enhance onboarding and research key handling ([f1d1332](https://github.com/trycompai/crm/commit/f1d133213042573672fc0a1d819290221eb686a1))
* **api:** implement Context.dev key verification and enhance capabil… ([d42a04e](https://github.com/trycompai/crm/commit/d42a04ec0d2a3d1d35839e8958ad01e12e8f0de0))
* **api:** implement Context.dev key verification and enhance capabilities handling ([5ca4eae](https://github.com/trycompai/crm/commit/5ca4eae9871615bfbffededaceeca2a9e4598348))
* **api:** implement delete functionality for companies, contacts, an… ([96bf31b](https://github.com/trycompai/crm/commit/96bf31b72d0c8d8931d124e8670e2fc02601f830))
* **api:** implement delete functionality for companies, contacts, and deals ([4457f73](https://github.com/trycompai/crm/commit/4457f7348a222ef32d34dedb74c75202c50a01a1))
* **app:** add dashboard and overview components for enhanced user experience ([181bd28](https://github.com/trycompai/crm/commit/181bd28b016c1abacaeec3cf3581e76011af6152))
* **landing:** enhance agent section and footer for improved layout and user engagement ([ad4ceaa](https://github.com/trycompai/crm/commit/ad4ceaa9abec8eb5a829a2c6d8553614441e3519))
* **proxy:** implement marketing flag for landing page visibility ([81a36d6](https://github.com/trycompai/crm/commit/81a36d66da79564a01a68af43c8639bfd676bdfd))
* **seo-audit:** add SEO audit skill and related resources ([f266040](https://github.com/trycompai/crm/commit/f266040348e91c689170be5d459fe8a9dbf5df64))
* **turbo:** update test dependencies and document workspace behavior ([6d2e6e4](https://github.com/trycompai/crm/commit/6d2e6e445c0618fb73f30f161767f52b647064b3))


### Fixes

* **app:** generate route types before type checking ([03d4069](https://github.com/trycompai/crm/commit/03d406976cc0a15601b53516a3041c27606489ed))
* **proxy:** refine redirect logic for sign-in path ([73875f0](https://github.com/trycompai/crm/commit/73875f0cc22852a035a4f832beb3ced6d111decd))
* **proxy:** update redirect logic for signed-out users ([8871e49](https://github.com/trycompai/crm/commit/8871e49d153db694933537a6ac28219d7761478b))


### Refactors

* **api:** enhance deletion logic and activity stamp handling ([68f6014](https://github.com/trycompai/crm/commit/68f6014eeb68b3fe863fd81e7cb266e2a309d4d0))
* **api:** improve email normalization and enhance record deletion handling ([277afef](https://github.com/trycompai/crm/commit/277afef311bd0aa3f48443046052d588c912d673))
* **api:** update record deletion tests and enhance agent task handling ([82694a6](https://github.com/trycompai/crm/commit/82694a6c4a3b9774e672207e9ca9f413c96dd9fe))
* **landing:** remove unused Link imports from agent and capabili… ([e2a5a7f](https://github.com/trycompai/crm/commit/e2a5a7fc8dd42bdb210e4b1ea851ebde46195392))
* **landing:** remove unused Link imports from agent and capabilities sections ([66213dd](https://github.com/trycompai/crm/commit/66213dd2dec88954a831771ccb087f78ce7d7e20))
* **landing:** replace Link components with divs for improved layout consistency ([79749f5](https://github.com/trycompai/crm/commit/79749f5e0f760a7d8ceacac6a02e5c30e1d9d2e1))
* **proxy:** streamline onboarding and research gate handling ([a189eab](https://github.com/trycompai/crm/commit/a189eab99a74e574ca95df8648d58c9109bad0e1))
* **proxy:** streamline onboarding and research gate handling ([14cb932](https://github.com/trycompai/crm/commit/14cb93285600164f61834126098ad7d507141f82))


### Documentation

* **env:** document landing page behavior based on IS_MARKETING flag ([bde4fd5](https://github.com/trycompai/crm/commit/bde4fd55aeb848f3fb7b4ee207f12c5bf37c7866))
* **env:** update .env.example and api.md to clarify marketing flag usage ([34900ae](https://github.com/trycompai/crm/commit/34900ae78faa490f0bbe6fc8d9a2fc742f7dd959))
* **README:** add stars badge for project visibility ([4dd7e90](https://github.com/trycompai/crm/commit/4dd7e90632d98911c5a4531848ef6bdf9626eb19))
* **README:** align images for better presentation in the README ([a075794](https://github.com/trycompai/crm/commit/a075794975b2beef2cdab16cf11e38b5d0bd3423))
* **README:** remove duplicate stars badge and improve project visibility ([96173a1](https://github.com/trycompai/crm/commit/96173a1ebb6f37167cac443a4f508ef7f15433cb))
* **README:** update stars badge positioning for improved visibility ([b48268e](https://github.com/trycompai/crm/commit/b48268e18cf93686006a7d57ee31918fb41c8ecb))

## 1.0.0 (2026-08-03)


### Features

* **brand-mapping:** introduce fillable function and enhance brand update logic ([aad5945](https://github.com/trycompai/crm/commit/aad59457baca4d99fcb0e693e86623c593fccae7))
