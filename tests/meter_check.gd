extends Node
## The readout's part bars are live meters: while the music plays they move
## with it (not only when the listener moves), and the Remix window's level
## sliders show the same levels. Needs an audio driver that
## mixes, e.g. --audio-driver Dummy.
##   godot --headless --audio-driver Dummy --path . res://tests/meter_check.tscn

func _ready() -> void:
	var g: Node = load("res://scenes/beacon_field.tscn").instantiate()
	add_child(g)
	await get_tree().create_timer(0.5).timeout
	Transport.start()
	var seen := {}
	for i in 40:
		await get_tree().create_timer(0.05).timeout
		for role in g.player.meters:
			if not seen.has(role):
				seen[role] = []
			seen[role].append(snappedf(g.player.meters[role], 0.01))
	var moving := 0
	for role in seen:
		var vals: Array = seen[role]
		var lo: float = vals.min()
		var hi: float = vals.max()
		print("  %-8s %.2f..%.2f" % [role, lo, hi])
		if hi - lo > 0.05:
			moving += 1
	# The Remix window's sliders: the same numbers, in every part's track.
	var ui: RemixUi = g.hud.remix_ui
	ui.set_open(true, false)
	var shown := 0
	var same := true
	for i in 20:
		await get_tree().create_timer(0.05).timeout
		ui._process(0.0)
		for role in Remix.PARTS:
			var level := float(ui._meters[role].get_meta("level"))
			same = same and level == float(g.player.meters.get(role, 0.0))
			shown += 1 if level > 0.05 else 0
	if not same or shown == 0:
		printerr("FAIL: the Remix sliders show the live levels (same %s, %d above zero)" % [same, shown])
	Transport.stop()
	await get_tree().process_frame
	await get_tree().process_frame
	var still := Remix.PARTS.all(func(role): return float(ui._meters[role].get_meta("level")) == 0.0)
	if not still:
		printerr("FAIL: stopped, the Remix sliders are empty")
	var ok := moving >= 2 and same and shown > 0 and still
	print("meter_check: %s (%d parts moving while standing still)" % ["OK" if ok else "FAILED", moving])
	get_tree().quit(0 if ok else 1)
