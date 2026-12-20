# Semantic visuals

`canvas` bands are authored in `deck-spec.json`; the model describes the relationship and the
automatic composer computes coordinates. Do not write normalized positions in ordinary deck work.

```jsonc
{
  "pattern": "canvas",
  "height": 900,
  "visual": {
    "family": "illustration",
    "focus": "A handbook search separates a known balance from a policy rule and a state change.",
    "nodes": [
      { "label": "Known balance", "note": "Read employee 4821's current record" },
      { "label": "Policy search", "note": "Find the passage that answers the rule" },
      { "label": "State change", "note": "Apply an approved leave update" }
    ],
    "image": {
      "file": "assets/lookup-search-action.png",
      "layout": "annotated",
      "side": "left",
      "use": "Show a record lookup, handbook search, and deliberate state change as distinct operations.",
      "description": "A library workbench scene combines an employee record drawer, an open handbook under a magnifier, and a stamped leave calendar."
    },
    "explanation": "The scene separates reading known state from selecting evidence and changing state.",
    "example": "Employee 4821's balance is a lookup; the carry-over rule needs handbook search.",
    "tradeoff": "A text response can hide whether ranking or a state change actually occurred.",
    "inspect": "classify call role"
  }
}
```

Keep the referent mode coherent. Raster `illustration` bands use `visual.image` as their main
scene and should omit `focusObject` and `nodes[].object`. Use object-level drawings with semantic
non-raster families such as `evidence`, `threshold`, `field`, or `map`. When both intuition from
an image and an editable explanatory structure are needed, split them into deliberate hybrid zones
instead of sending both modes through one automatic frame.

Prefer the raster mode when the audience should recognize a scene, person, environment, ordinary
object, or human action. A generated image gives those ideas texture and context. Reserve native
objects for precise geometry, measured data, true sequences, networks, or transformations whose
endpoints need to remain inspectable. Do not represent a lookup or tool role with an isolated
pictogram.

The complete example above is the raster `illustration` shape. Keep `layout: "annotated"` inside
`visual.image` when two to four short labels or notes need dedicated gutters beside the image. Put
those labels in `nodes`, omit both `nodes[].object` and `focusObject`, and keep the image text-free
so exact wording remains editable in Excalidraw.

Do not combine `family: "illustration"` with `focusObject` or `nodes[].object`. Use a separate
hybrid band when a raster scene and an editable explanatory structure both need to be visible.

## Native data vignettes

Use `visual.data` only with `family: "illustration"`; the image remains the intuition and the
data vignette becomes the editable, inspectable referent beside it. Other families reject
`visual.data` during automatic composition instead of silently dropping it.

The bounded kinds are deliberately synthetic and must say so in `caption`:

```jsonc
{
  "data": {
    "kind": "token-sequence",
    "caption": "Synthetic illustrative example — toy IDs are not real tokenizer output.",
    "pieces": [
      { "text": "The", "id": "toy-01" },
      { "text": " sky", "id": "toy-02" }
    ]
  }
}
```

`lookup` accepts a toy `key`, bounded rows with finite vectors, and `selected`; `distribution`
accepts bounded candidate labels, positive probabilities summing to one, and `selected`. Do not
invent real model/tokenizer output or unlabelled probabilities. The renderer preserves these
values in editable rows/bars and the outline.

## Rendered capacity (audited)

The composer measures authored text through the real Excalidraw converter and rejects geometry
that cannot fit. Keep support copy concise enough to remain readable at normal frame zoom:

- `thesis` — one rendered line, at most **120 characters**. Without a thesis the frame simply
  opens on its shapes; the composer never invents one.
- `explanation`, `example`, `tradeoff`, and `evidence` are rendered as separate editorial groups
  beside or below the referent; do not compress them into one detached essay line.
- `inspect` — at most **84 characters**. The command must survive rendering typeable: a cut-off
  command is worse than none.
- Labels and notes are open typography in composed families. A semantic object is a substantial,
  editable drawing that explains a concept, while its label and note remain open typography beside
  it. Do not reduce the object to a tiny mark or put prose inside a universal ellipse/diamond/card.

Callout `kind` is one of exactly `example`, `boundary`, `inspect`, or `warning`.
Every semantic icon carries that kind in `customData.semanticKind` and keeps a
visible label; the native icon primitives are ellipse, diamond, line, and
triangle respectively. The icon is not wrapped in a new card.

Migration compatibility is temporary: an omitted `kind` on an object, or a
legacy string callout, is normalized to `example` so existing exemplars remain
buildable. An explicit unsupported kind is rejected; arbitrary values are
never silently accepted.

## Families

Choose the family by relationship, not by colour. The family names a relationship, not the size or
importance of its visual referent. Plan whether the frame needs a hero scene, a central system
drawing, an annotated worked example, or a supporting evidence mark before selecting the family:

| Family | Visual argument | Useful inputs |
|---|---|---|
| `illustration` | a topic-specific raster hero scene or annotated worked example carries the intuition while callouts/data add precision | `image`, `focus`, `callouts`, depth fields, optional `data` |
| `orbit` | several levers converge on one focal system | `focus`, `nodes` |
| `field` | options sit on two meaningful dimensions | `nodes`, `axisX`, `axisY` |
| `spotlight` | one focal idea is surrounded by reasons and implications | `focus`, `callouts` |
| `constellation` | related ideas form a neighborhood without a forced order | `nodes`, `focus` |
| `evidence` | a claim is surrounded by visible source, example, or observation marks | `focus`, `nodes`, `evidence` |
| `matrix` | options become legible on two decision dimensions | `focus`, `nodes`, `axisX`, `axisY` |
| `threshold` | a boundary separates two meanings or decisions | `left`, `middle`, `right`, `nodes` |
| `map` | a hub connects a non-linear neighborhood | `focus`, `nodes` |

`pipeline` and `journey` remain available for genuinely sequential claims, but they are legacy
families and are not part of the automatic rotation. `tension` is also retained for compatibility;
prefer `threshold` when the visual argument is a boundary rather than a process.

`nodes` may be short strings or `{label, note, object}` objects. For integrated scenes, use three
primary nodes for `threshold` and `tension`, four for `field` and `matrix`, up to five for
`pipeline`, and up to four for `journey`. `orbit`, `spotlight`, and `constellation` use up to four
nodes. `map` and `evidence` use up to four satellites around one `focusObject`. Keep labels
scannable and put depth in `explanation`, `example`, `tradeoff`, or `inspect`, not in a tiny label.
The composer measures labels and notes separately and routes connectors through the available
gutters.

For the structured `comparison` family, `nodes[].object` places a substantial artwork above the
column heading. It belongs to that column and keeps a clear gap before the heading and item list.
Other structured families do not infer object artwork from `nodes[].object`.

## Integrated explanatory drawings

Use `nodes[].object` when the frame needs several precise geometric concepts to work together. Use
`visual.focusObject` only for `map` or `evidence`, where one dominant referent carries the frame
and the other nodes explain its neighborhood. The automatic composer chooses the layout, but the
spec must supply the relationship and the pairing.

Prefer a generated raster scene when the visual should depict a recognizable subject, environment,
human action, or textured metaphor. Native objects should explain geometry that benefits from
editability, such as a true sequence, a measured matrix, a network, or a transformation with
inspectable endpoints.

The supported semantic object kinds are `document`, `index`, `query`, `search`, `network`,
`answer`, `filter`, `rank`, `key`, `action`, `chunks`, `window`, `archive`, `match`, `merge`, and
`verify`. Choose a kind for what the audience should understand. For example, a product launch
frame could pair `archive` for the backlog, `filter` for the prioritization rule, and `window` for
the small set entering the next cycle. The objects should make that transformation visible, with
clear labels attached to the relevant drawing. Do not choose a literal pictogram when a generated
scene can show the real lookup, action, or decision.

Every object receives its own editable group. Connectors may show a genuine relationship, but they
must run through clear gutters and terminate at the intended object. Never allow a connector to
cross a label, a note, or another object's drawing. Review the rendered frame at its intended zoom
and inspect the final Excalidraw element bounds, not only the semantic JSON.

## Native drawings

Legacy `drawing.kind` values remain available as an explicit opt-in for compatibility. They create one editable
supporting referent for older specs. New frames should use a generated image when the concept is
visual or recognizable, and use object-level drawings when several precise geometric concepts
need to be inspected together. Select one explicitly only when a single simple geometric metaphor
fits the claim:

```jsonc
{
  "family": "threshold",
  "drawing": { "kind": "bridge" },
  "focus": "The policy boundary changes what can pass"
}
```

The supported legacy kinds are `spark`, `target`, `bridge`, `lens`, `constellation`, `stack`,
`trail`, and `balance`. `drawing: false` or `drawing: "none"` opts out when another referent
already carries the idea. Raster `illustration` frames use their topic-specific PNG and do not
receive a legacy native drawing. Keep any legacy drawing secondary to the main explanation and
inspect the rendered PNG to ensure it does not compete with labels or evidence.

## What the composer owns

- normalized coordinates and spacing;
- shape choice and palette variants;
- connector paths and arrow direction;
- object placement, paired labels, and separate editable drawing groups;
- surface colour and readable text colour;
- Excalidraw conversion, frame membership, and validation.

The generated `auto-composition-spec.json` is an inspection artifact. It is not the input contract.
Only reach for the low-level `composition-spec.json` when a frame needs a custom image placement or
one-off element that the semantic families cannot express.

For a 10+ band deck, use at least two `illustration` frames with different visual metaphors. The
automatic composer reads each PNG's dimensions and fits a side zone without hand-authored geometry.
Keep the asset text-free and review it before building the deck.

Every other composed family may appear at most **twice** in a substantial (8+ band) deck — the audit
enforces this the same way it caps structured patterns, because repeating one composition with new
content is the "same boxes, different colours" failure SKILL.md rejects. Raster illustrations are
exempt: SKILL.md requires them. Every family also honours two reserved strips: the thesis line owns
the top-left of the body, and editorial support owns the lower body; visual zones are laid out around
both. Review generated PNGs at 1600×900 and 1280×800 before calling a canvas complete.
