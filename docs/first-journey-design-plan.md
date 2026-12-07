# First Journey Design Plan — Lantern Vale

**Status:** design plan only; no gameplay code or assets changed.

**Focus:** the opening sequence, first region, travel to the first major boss, and the player's return to exploration afterward.

**Creative target:** evoke the broad pleasures of *Elden Ring*—landmark-led navigation, discovery, dangerous detours, meaningful rest points, and a memorable boss—while keeping Lantern Vale's world, story, combat language, and visual identity original.

## 1. One-sentence experience goal

The player leaves the extinguished watchfires of Ashen Gate, follows the signs of a drowned river and a bell that answers the lantern, discovers that the landscape itself remembers a hidden road, rests at the Unmoored Shrine, then chooses when to enter the roost of Minokawa, the Drowned Sun.

The first boss should feel **near enough to haunt the whole journey, but far enough that the player earns the encounter through travel and preparation**.

## 2. Design pillars

1. **Landmarks before directions.** Show the player a distinct shape, sound, light, or terrain feature that suggests where to go. The compass, ledger, and current-thread text support orientation; they should not replace observation.
2. **A recommended route, not a compulsory corridor.** The main road is the safer, more legible way to the roost. Side paths and early challenges remain possible. Prefer terrain, threat, and visibility to invisible walls or mandatory key gates.
3. **The lantern is the game's signature verb.** It reveals buried traces, rewards careful searching, unsettles hunters, and creates the opening to damage Minokawa. Teach these uses gradually, then combine them in the boss encounter.
4. **Small discoveries have useful consequences.** An optional cache, echo, or shortcut should give a resource, a clue, a practical route advantage, or all three—not just a map icon.
5. **Rest points turn a long journey into a fair one.** The Unmoored Shrine should clearly establish the player's next checkpoint before the boss approach.
6. **Keep the world and lore original.** Use broad inspirations such as a dangerous open region, environmental storytelling, and an encounter that can be approached in different ways. Do not reproduce another game's characters, locations, dialogue, art, or exact encounter structure.

## 3. What already exists in the project

These are implementation facts, not proposed additions:

- The title screen already presents *Lantern Vale*, an opening passage, a ruin/lantern silhouette, and Begin / Continue / New Journey actions.
- Starting a new journey places the player near **Ashen Gate** (location center `(-58, 42)`). The initial thread says: **“Follow the old road to Wicker Crossing.”**
- The route locations are Ashen Gate → Wicker Crossing → Orison Orchard → Silted Belfry → Veiled Hollow → Unmoored Shrine → Minokawa's Roost. A loop link returns from the roost to Ashen Gate.
- The first major boss is **Minokawa, the Drowned Sun**, at Minokawa's Roost (`(-67, -4)`) in the same continuous Region 01—not in a separate level. Its arena is about 17 units in radius; the built slate floor is 15.4 units in radius.
- The boss actor is created with the world but encounter updates begin only when the player is within 32 units of its center. It wakes from its dormant state within 23 units of the arena. Therefore, it can potentially be approached early if the terrain allows it; the current route graph is guidance, not a quest lock.
- The Ashen Gate and Unmoored Shrine both have checkpoints. Resting heals the player, sets the respawn checkpoint, restores enemies, and saves progress.
- The lantern reveals nearby traces. The Pale Causeway is a hidden route discovery; finding it opens a physical path/collider between the Wicker Crossing side of the region and the shrine side.
- Wicker Crossing has two Vale Wolf spawns. Orison Orchard has the Mothglass Cache; Silted Belfry has the Drowned Bell Echo.
- Defeating Minokawa awards the Feather of the Drowned Sun, 240 Essence, and three Lantern Skill Points. The ending panel is explicitly a regional milestone, and returning from it leaves the vale open to explore.

### Route scale (planning estimate)

Using straight-line distances between the current location anchors, the recommended sequence from Ashen Gate to the roost totals about **323 world units**. Ashen Gate to the roost is only about **47 units in a straight line**. These are coordinate estimates, not measured play time or a guarantee of walkable path length.

The secret Wicker Crossing → Unmoored Shrine link is about **94 units** anchor-to-anchor. The main links from Wicker through Orchard, Belfry, and Hollow to the shrine total about **223 units**. That makes the shortcut a substantial route discovery; make it feel like earned knowledge, not a required solution.

## 4. Proposed first-journey beat sheet

| Beat | Player experience | Design purpose and direction |
|---|---|---|
| **0. Title and entry** | The player sees the existing dark-fantasy title screen and chooses Begin Journey. A brief loading caption gives way to control. | Preserve the quiet, literary tone, but keep the wait short and the transition clear. Don't start with a long unskippable cinematic. The world should become playable as soon as it is ready. |
| **1. Ashen Gate — first orientation** | The player takes control near the abandoned hall, well, fences, and warm Ashen Gate lantern. The HUD names the location and points toward Wicker Crossing. | Give the player a few seconds with no immediate attack. Let them turn the camera and notice a strong forward cue: the old road, a drowned stream glint, or a distant dead tree line. The lantern should begin dormant, with an unobtrusive prompt that it can be lit and pulsed. No combat tutorial wall. |
| **2. The road to Wicker — first field signs** | The player follows a readable but not glowing road. Damaged fencing, root marks, a broken column, and the stream gradually pull them toward the woven crossing. | Use repeated environmental motifs to confirm direction without a constant waypoint arrow. If the player wanders, use distant landmark silhouettes and the ledger/map rather than an invisible leash. Keep the first detour small and safe enough to explore. |
| **3. Wicker Crossing — first danger** | The crossing is a clear threshold: woven roots over dark water, two wolves in the area, and signs of something living under the bridge. | Stage the two wolves so the first is readable before the second can pressure the player. Teach one combat lesson at a time: recognize a wind-up, dodge or guard, then use a lantern pulse to create a brief opening. The goal is a tense first skirmish, not a mini-boss or an unavoidable gank. The crossing should also provide a view back toward Ashen Gate so the player understands the world is connected. |
| **4. First branch — choose curiosity or speed** | After the crossing, the player can follow the main road toward Orison Orchard or inspect the surrounding ground for traces and resources. | Offer a clear primary route, plus at least one side approach that re-joins it. Do not require the cache to continue. Make a safe shortcut or return line legible after discovery so backtracking feels deliberate rather than confusing. |
| **5. Orison Orchard — optional reward** | Black, glassy fruit and an old root frame the Mothglass Cache. Lighting or pulsing the lantern reveals the trace; interacting collects it. | This is the first low-risk demonstration that exploration can restore resources and improve the build. The current reward—one Mothglass Shard, 45 Essence, and 12 lantern charge—fits the beat. Place the cache where it can be noticed from a nearby path but not collected accidentally while sprinting through. |
| **6. Silted Belfry — story through an object** | The drowned bell tower is visible before the player reaches it. A sound or vibration changes when the lantern is lit; the Drowned Bell Echo lies beneath the tower. | Use a distinct audio cue as a landmark and as a clue. The echo reward—an Ember Thread, 72 Essence, and 18 lantern charge—should make the optional route feel valuable. The player learns that the lantern doesn't only reveal loot; it lets the valley answer. Avoid a long lore dump. Deliver story through a short echo line, world change, or bestiary/ledger entry. |
| **7. Veiled Hollow — discover the shortcut** | Mist hides a pale trace near the stairway. Lighting the lantern reveals a trace; a pulse can reveal it at a distance. Interacting with the discovery opens the Pale Causeway. | This is the first major “I found a way through” moment. Show the causeway forming or surfacing, then give the player a clear view of where it leads. Its reward—24 Essence and 8 lantern charge—is secondary to the route itself. The player should be able to understand the shortcut's endpoints and choose whether to take it. Do not hide the only path to the boss behind this discovery. |
| **8. Unmoored Shrine — preparation and checkpoint** | The player reaches a sheltered, warm refuge with a clear view toward the ridge and the roost's direction. Interacting with its lantern heals, saves, and sets the respawn point. | Mark a deliberate pacing change: quiet audio, readable interaction prompt, and time to inspect the ledger or equipment. The current objective already says to rest, kindle the shrine, and seek the roost. Make that prompt informative but not mandatory; players should be able to leave without managing menus. This checkpoint makes the boss attempt fair and teaches the region's recovery loop. |
| **9. Roost approach — foreshadow, then allow choice** | The approach grows quieter and less inhabited. Broken slate, wind, a shadow passing over the ridge, and a distant wingbeat guide the player toward a bowl of shattered stone. | Let the player see evidence of Minokawa before the health bar appears. Keep the boss name and full combat HUD hidden until the awakening trigger. Use terrain to make the recommended route safer and more legible than a straight-line beeline; if an adventurous player finds a dangerous shortcut, allow the early challenge instead of an invisible boundary. |
| **10. Minokawa's Roost — first major boss** | The player enters the slate arena, sees the dormant silhouette rise into motion, and receives the boss name only when the encounter wakes. | Keep the opening brief and skippable by movement—no long camera lock. Provide a readable first telegraph before high damage. Preserve the signature solution: pulse the lantern during Minokawa's descent to force a crash and expose the heart, then attack during the vulnerability window. Give visual and audio feedback for telegraph, crash, recovery, and vulnerability. The boss must be learnable through observation, not a hidden damage check. |
| **11. Victory — reward, then return to the world** | The player receives the Feather of the Drowned Sun, Essence, skill points, and the regional “thread complete” message. Returning to the roost restores control and leaves the valley walkable. | Keep the current promise that the road beyond remains open. The victory should feel like a milestone and not imply the whole game is over. Give the player a new reason to inspect the ledger or revisit a prior landmark, while preserving the ability to roam and finish discoveries. |

## 5. Boss encounter plan

### Foreshadowing ladder

1. **Before Wicker:** a change in the light or a large shadow crosses the valley once; no name or boss UI.
2. **At the Belfry:** an echo hints that something circles above the ridgeline and that light can interrupt its descent.
3. **At the Shrine:** a short line or environmental view establishes the roost as the next dangerous landmark.
4. **On approach:** wingbeat, dust or leaf response, and a silhouette; still no health bar.
5. **At awakening:** announce Minokawa, enter combat mode, and begin with a safe, readable pattern before escalating.

### Encounter learning curve

- **First pass:** telegraph → swoop → lantern pulse → crash → exposed-heart attack window. Make this sequence legible and survivable if the player reacts correctly.
- **Later cycles:** mix the talon sweep and altered flight timing so the player must watch, not repeat a fixed button combo. Preserve clear wind-up tells.
- **Later phase:** increase pressure and arena movement, but retain the lantern counterplay. Do not make lantern charge so scarce that the central mechanic becomes unavailable during the fight.
- **Failure:** respawn at the most recently kindled checkpoint. The player should be able to return to the arena promptly and understand what defeated them. Decide explicitly whether any resource is lost; the current death flow respawns and heals but does not visibly describe an Essence drop. For the first region, avoid adding a punitive loss rule without clear communication and a recovery affordance.

## 6. Open-world guidance and fairness

- Keep the current compass and Wayfarer's Ledger, with undiscovered locations unnamed. The map should answer “what have I learned?” rather than “where must I go next?”
- Make the main road visible through ground treatment, broken fencing, roots, lantern color, and skyline composition. Use the HUD objective as a backup, not the primary navigation method.
- Let optional discoveries pay off in practical terms: resources, lore, a shortcut, or boss knowledge.
- Provide at least two approaches to the shrine/roost side: the long scenic route and the revealed Pale Causeway. The shortcut should reduce backtracking without invalidating the main route's points of interest.
- Do not force the player to clear every wolf or collect every trace before entering the boss arena. If the direct approach is too easy, tune ridges, slopes, hazards, and patrol routes before adding a hard gate.
- Keep boss readiness understandable: the Unmoored Shrine is the safe preparation point; the first arena approach should be visibly different from normal exploration.

## 7. Pacing targets for playtests

These are **targets to validate**, not current measured completion times:

- Title-to-control transition: under 30 seconds after the player chooses Begin Journey on a typical desktop load.
- Ashen Gate orientation: 30–90 seconds before the player chooses to follow the road.
- First Wicker combat: encountered in the first 3–6 minutes; a cautious player can separate the enemies.
- Optional Orchard/Belfry discoveries: each adds roughly 1–3 minutes, depending on exploration.
- First arrival at Unmoored Shrine: target 10–18 minutes on a blind, exploratory run.
- First Minokawa attempt: target 15–25 minutes on the recommended route; the secret shortcut or direct route may shorten this. Adjust after observing real playtests.
- Boss duration: target 3–7 minutes for a first successful attempt after learning the tells; balance toward a few readable cycles rather than a long endurance test.

## 8. Implementation phases (when implementation is requested)

1. **Flow audit:** confirm that the current title → loading → Ashen Gate → Wicker objective works on keyboard, mouse, and gamepad. Verify menu focus, loading feedback, and pointer capture without treating a report as an engine diagnosis until reproduced.
2. **Route readability:** tune the main path's ground and landmark sightlines; confirm Ashen Gate, Wicker, Belfry, Shrine, and Roost can be navigated without relying on the objective text.
3. **First-combat pacing:** playtest wolf spacing, telegraphs, resource cost, and the lantern pulse tutorial. Ensure the player can fight one wolf at a time if desired.
4. **Discovery and shortcut:** test lantern reveal radii, collectible prompt, causeway visibility, collision, save persistence, and both directions of travel.
5. **Checkpoint and boss route:** validate shrine rest/respawn, enemy restoration, boss awakening distance, arena entry, and early-arrival behavior.
6. **Boss readability and reward:** test telegraph timing, crash/pulse interaction, vulnerability duration, phase transition, victory reward, and return-to-roam behavior.
7. **Polish and performance:** run the complete route at common PC resolutions; check shadow/fog readability, audio transitions, camera obstruction, loading, and save/continue behavior.

## 9. Acceptance criteria

- A new player understands the first objective and can reach Wicker without a forced waypoint arrow.
- The first combat demonstrates readable danger and the lantern's combat value without demanding a specific build.
- At least one optional discovery offers a tangible reward before the boss; neither the cache nor echo is required to continue.
- The Pale Causeway can be discovered, visibly opened, traversed, saved, and used after reloading.
- The Unmoored Shrine reliably becomes the player's checkpoint before the recommended first boss attempt.
- Minokawa is a distinct destination in the same continuous region; the encounter does not begin from the starting area, and its first attack has a readable tell.
- Players can choose the recommended route, discover the shortcut, or attempt a riskier early approach if the terrain permits.
- Defeating Minokawa gives a satisfying regional milestone and returns the player to an explorable valley.
- Every story beat uses Lantern Vale's original names, lore, environmental motifs, and mechanics.

## 10. Scope guardrails

This plan covers only the player, environment, navigation, encounters, progression, and the first boss already present in Lantern Vale. It does not propose generating or importing new bosses, players, NPCs, or monsters. Asset additions, map alterations, and code changes should be considered only after the flow and playtest goals above are approved.
