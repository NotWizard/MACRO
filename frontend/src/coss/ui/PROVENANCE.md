# coss ui · vendored sources

Retrieved 2026-11-23 from the official coss registry. SHA-256 below covers each original UTF-8 `files[0].content`, before adaptation.

| Component | Registry URL | SHA-256 |
|---|---|---|
| SegmentedControl | https://coss.com/ui/r/segmented-control.json | `7ccc17c69bf36e2d5be634ba32959d00ad6ff7f3b46cc1b7ff4a93f92e4f74b9` |
| Popover | https://coss.com/ui/r/popover.json | `ff9b981ce4e68b86a266f69480c59967c7065aacfa2d4ce927d91a1eff0035cf` |
| button | https://coss.com/ui/r/button.json | `1e65556bde3071f90f61825cf573aec74bdd8695824470bea3dae4d68a6b8fc8` |
| field | https://coss.com/ui/r/field.json | `02ffda39f73f04638f580fd1fbb76e783cb252f9a87ecebdd62fb4bd0d1393ff` |
| input | https://coss.com/ui/r/input.json | `3d488d491eb4e63642adc8b9354b0b0cc5b8ec4e284bbc26da7e2516f24980a4` |
| dialog | https://coss.com/ui/r/dialog.json | `29e99f5d39307acd3781ee0c8f78aabe6d637f667fb3b7893820e4621ddcce7b` |
| tooltip | https://coss.com/ui/r/tooltip.json | `0ac59089d1d813b7eb1cd9e08ed2ff3b3931e4024df649ddb45b1eb43d50f694` |
| table | https://coss.com/ui/r/table.json | `b21f811291d6a1706874cb37dd568b922fb5d8b053e6636b7b0e9e9c6320c98d` |
| empty | https://coss.com/ui/r/empty.json | `c1d099ad14211cfd92dbf10c169c9e178e85ec82d0160d4f814ac73be3df257b` |
| spinner | https://coss.com/ui/r/spinner.json | `5116d0ec549bf70d20d5359a485e6792b6c87d89a389102ad6c3f44312c23972` |
| sheet | https://coss.com/ui/r/sheet.json | `f1d3361a490c9d9a49a4289604aaf6995cb0b138728c3068ba94ee6c9337978a` |
| checkbox | https://coss.com/ui/r/checkbox.json | `a1b8b4180a39a47c47bd2b50e432d0911da6efe3b963b065b3b5cb8893760047` |
| checkbox-group | https://coss.com/ui/r/checkbox-group.json | `f78494035296e12c0ff602022338bb8f37a46f3a15647b53f0b2e8ac6c97f45e` |

Upstream: [cosscom/ui](https://github.com/cosscom/ui), MIT, copyright coss.com and Origin UI. License shipped in [public/licenses/coss-ui.txt](../../../public/licenses/coss-ui.txt).

Local changes: upstream class combiner replaced by clsx, Tailwind 4 classes replaced by Macro token classes in ../controls.css. Preserve Base UI primitives, render/mergeProps composition, indicator geometry/observers, and Portal/Positioner/Popup behaviour. No Next.js server components in this frontend.

The SPA uses Dialog and Sheet as modal surfaces. The local adapter uses native scroll containers, Macro tokens and localized labels, and keeps the registry's Base UI ownership of portals, modal focus and return focus. The button variant classes are mapped to Macro colors. Other vendored components keep their upstream composition with slot-level theme overrides. The build does not download registry files at runtime.
