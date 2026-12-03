# Roll-up garage door type (upstream to LabLayout)

MotorsportERP added a fifth door type to its copy of LabLayout (`lablayout/builder.html`). This note gives the exact changes so they can be applied to `site/builder.html` in the LabLayout repo.

## What it does

- **New door type `rollup`** ("Roll-up garage door") in the door's **Doorway** dropdown, next to swing, double, sliding and open.
- **On the plan** a roll-up door draws as:
  - a heavy solid line across the opening (the door curtain);
  - a thin dashed line just inside the room (the overhead track). It sits 18% of the door width in, at most 1.5 ft.
  - It has no swing arc, so a wide garage door doesn't sweep a huge quarter-circle across the floor.
- **Exported tracker:** it draws the same way in the exported tracker HTML.
- **Layout spec:** a door item can set `"door_type": "rollup"`. Any other type works too: `"swing"`, `"double"`, `"slide"` or `"open"`.

## Changes to `site/builder.html`

There are four edits. Both drawing functions already have a branch for `slide`, and the new `rollup` branch goes directly after it.

### 1. Editor plan drawing (`doorG`, uses `t`)

Find the `else if(t==='slide'){…}` branch. Directly after its closing `}`, add:

```js
 else if(t==='rollup'){const k=sg*Math.min(L*.18,1.5);o.push(`<line x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}" stroke="${c}" stroke-width="${sw*2.4}"/><line x1="${A[0]+n[0]*k}" y1="${A[1]+n[1]*k}" x2="${B[0]+n[0]*k}" y2="${B[1]+n[1]*k}" stroke="${c}" stroke-width="${sw}" stroke-dasharray="${sw*4} ${sw*3}"/>`)}
```

### 2. Exported tracker drawing (uses `f.dt`)

Find the `else if(f.dt==='slide'){…}` branch, the one just before `function drawMap`. Directly after it, add the same code with `f.dt` in place of `t`:

```js
 else if(f.dt==='rollup'){const k=sg*Math.min(L*.18,1.5);o.push(`<line x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}" stroke="${c}" stroke-width="${sw*2.4}"/><line x1="${A[0]+n[0]*k}" y1="${A[1]+n[1]*k}" x2="${B[0]+n[0]*k}" y2="${B[1]+n[1]*k}" stroke="${c}" stroke-width="${sw}" stroke-dasharray="${sw*4} ${sw*3}"/>`)}
```

Watch which variable each function uses. Putting `f.dt` in the editor's `doorG` throws `ReferenceError: f is not defined`, and then no plan draws at all.

### 3. Doorway dropdown in the piece panel

```diff
-['slide','Sliding door'],
+['slide','Sliding door'],['rollup','Roll-up garage door'],
```

### 4. Spec import (`specToProject`), door items

```diff
-u={id,name:it.name||'Door',mapOnly:true,kind:'door',
+u={id,name:it.name||'Door',mapOnly:true,kind:'door',...(it.door_type?{dtype:it.door_type}:{}),
```

## Docs to update upstream

- **`site/AI_LAYOUT_GUIDE.md`:** add a `door_type` row to the item fields table, described as `swing | double | slide | open | rollup` (doors only).
- **`FEATURES.md`:** in the Doors section, change "Door types: swing, double and sliding" to "Door types: swing, double, sliding and roll-up garage doors".
- **Optional library piece:** a `rollup` piece such as "Roll-up door 10 ft" with `fp:[10,.4]` and `dt:'rollup'`, alongside `door2` and `slide`.

## Example spec

```json
{ "kind": "door", "name": "Garage door A", "x": 0, "y": 1.8, "w": 0.4, "d": 8.4, "door_type": "rollup" }
```

## Testing

1. Import a spec containing the door above. The Doorway dropdown should read "Roll-up garage door", and the plan should show a solid line with a dashed line inside.
2. Switch the door between all five types in the dropdown. Each should redraw with no console errors.
3. Export the tracker HTML and open it. The door should draw the same way there.
