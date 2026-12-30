extends Node3D
## The globe: a beacon every 10° of latitude and longitude (614 in all), each
## with its own song. Walk the surface; the three closest beacons blend.
##
## Controls: WASD / arrows / gamepad walk, click the globe to go there, 1-9 jump to cities, T auto-walk, wheel zoom,
## Space play/stop, G back to the test grid.
## My beacons (MyBeacons): your own grids, planted songs and custom maps,
## blended with the globe. Zoom in close (down to about 1 km) to see them.
## Dev: `-- --shot=<path> [--frames=N] [--at=lat,lon] [--alt=units] [--play] [--fakegps=lat,lon] [--drafts-demo]`.

const MOOD_COLOR := {"Drift": Color("8fa7ff"), "Glow": Color("f5c04a"), "Tide": Color("2ec4b6"), "Pulse": Color("ff4f9a"), "Rush": Color("ff8a3d")}
const ACCENT := Color("ffb547")
const R := 300.0 # globe radius in scene units
const WALK_DEG := 6.0 # degrees per second
## Closest zoom: about 1 km above the ground, to see your own beacons.
const MIN_ALT := 0.05
const CITIES := [["London", 51.507, -0.128], ["New York", 40.713, -74.006], ["Tokyo", 35.68, 139.69], ["Lagos", 6.524, 3.379],
	["São Paulo", -23.55, -46.63], ["Sydney", -33.87, 151.21], ["Reykjavík", 64.147, -21.94], ["Mumbai", 19.076, 72.878], ["North Pole", 89.5, 0.0]]

var player: BeaconPlayer
var hud: BeaconHud
var menu: FieldMenu
var camera: Camera3D
var listener: MeshInstance3D
var arcs: MeshInstance3D
var highlights := [] # 3 glowing pillars over the active beacons
var halos := [] # and a soft glow around each, as big and bright as its share of the music
var labels := [] # 3 labels for the active beacons
var input: ListenerInput
var altitude := 90.0
var _cam_basis := Basis.IDENTITY
var _shot := ""
var _frames := 60
var _status := ""
var mine: MyBeacons
var user_mesh: MultiMeshInstance3D
var outlines: MeshInstance3D
var coasts: MeshInstance3D # the continents' coastlines (Natural Earth, public domain)
var _coast_lines: Array = []
var _coast_k := -1.0 # the altitude the coastlines were last built for
var _drawn_pool := {} # the pool the user beacons were last drawn from
var _drawn_at := Vector2(INF, INF)
var _drawn_alt := -1.0 # the zoom they were sized for


static func to_world(lat: float, lon: float, r := R) -> Vector3:
	var la := deg_to_rad(lat)
	var lo := deg_to_rad(lon)
	return Vector3(cos(la) * sin(lo), sin(la), cos(la) * cos(lo)) * r


func _ready() -> void:
	_build_world()
	player = BeaconPlayer.new()
	player.field = BeaconField.make_globe()
	add_child(player)
	player.load_songs("res://songs/globe.json")
	_build_beacons()
	hud = BeaconHud.new(player)
	hud.title_text = "MUSIC BEACON XR · GLOBE"
	add_child(hud)
	menu = FieldMenu.new("globe")
	add_child(menu)
	mine = MyBeacons.new()
	mine.player = player
	add_child(mine)
	mine.go_to.connect(_go_to)
	_build_user_beacons()
	_build_input()
	_build_walks()
	input.jump_to(Vector2(-0.128, 51.507))
	_start_follow()
	_parse_args()


## Walking comes from ListenerKit: keyboard / gamepad, click or tap the globe, wander.
func _build_input() -> void:
	speed = SpeedUi.new()
	speed.note = "Real speed: from the whole Earth even 100 m/s barely moves. To go far, long-press and Move or Jump."
	add_child(speed)
	speed.changed.connect(func(mps: float): input.space.walk_speed = mps / 111320.0)
	travel = TravelUi.new()
	add_child(travel)
	travel.chosen.connect(_go)
	travel.closed.connect(func(): _marker.visible = false)
	travel.back_pressed.connect(func(): _free = false)
	_marker = MeshInstance3D.new()
	var pin := SphereMesh.new()
	pin.radius = 1.0
	pin.height = 2.0
	_marker.mesh = pin
	var pm := StandardMaterial3D.new()
	pm.albedo_color = FieldMenu.ACCENT
	pm.emission_enabled = true
	pm.emission = FieldMenu.ACCENT
	pm.emission_energy_multiplier = 2.0
	_marker.material_override = pm
	_marker.visible = false
	add_child(_marker)
	plane = _make_plane()
	add_child(plane)
	route_arc = MeshInstance3D.new()
	route_arc.mesh = ImmediateMesh.new()
	var ram := StandardMaterial3D.new()
	ram.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	ram.albedo_color = Color(0.3, 1.0, 0.45, 0.85)
	ram.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ram.cull_mode = BaseMaterial3D.CULL_DISABLED
	route_arc.material_override = ram
	route_arc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(route_arc)
	flight_card = FlightCard.new(mine.flight)
	add_child(flight_card)
	flight_card.stop_requested.connect(func(): menu.stop_flight())
	input = ListenerInput.new()
	input.name = "ListenerInput"
	input.add_to_group("listener_input") # the Options panel's Auto-walk switch finds it
	input.space = ListenerSpace.geo(WALK_DEG)
	input.add_child(KeyboardSource.new())
	var ptr := PointerSource.new()
	ptr.camera = camera
	ptr.pick = PointerSource.sphere_picker(R, PointerSource.unit_to_lonlat)
	ptr.send_select = true # a tap places a map beacon while placing (MyBeacons)
	ptr.drag_px = 16.0 if BuildInfo.is_phone() else 8.0 # a fingertip wobbles more than a mouse: still a tap
	ptr.mode = "explore" # one finger turns the globe; tap a beacon or long-press to go somewhere
	input.add_child(ptr)
	add_child(input)
	input.moved.connect(player.set_position)
	# Walking, travel and following bring the view back to you; wandering doesn't,
	# so you can turn the globe (or pan the map) while it auto-walks.
	input.moved.connect(func(_p):
		if not input.moved_by_wander:
			_free = false)
	input.action.connect(_on_action)


func _on_action(name: String, arg: Variant) -> void:
	match name:
		"toggle_play":
			Transport.toggle()
		"switch_scene":
			menu.go_field("grid")
		"zoom":
			altitude = clampf(altitude * float(arg), MIN_ALT, 900.0)
		"select":
			if mine.flight.active() and _near_plane(arg):
				flight_card.open() # tap the plane: what flight it is
			elif input.traveling():
				input.stop_travel() # a tap while moving stops there
				_status = "Stopped here."
			elif not mine.place_at(arg.x, arg.y):
				_offer(arg, _tap_km(), true)
		"point":
			_offer(arg.pos, _tap_km() * 0.5, false, arg.screen)
		"orbit":
			_turn(arg)
		"orbit_end":
			_spin = Vector2(-arg.x, arg.y) * _deg_per_px()
		"jump":
			# A city (1-9): a jump like any other: a followed flight, auto-walk and
			# following your location stop, and the view comes back to you.
			var c: Array = CITIES[int(arg)]
			_go("jump", Vector2(c[2], c[1]))
			_status = "Jumped to " + c[0]


## The globe's surface: dark sea with the land shaded a little lighter, from
## data/land_mask.png (Natural Earth, public domain; equirectangular, white =
## land). Latitude and longitude come from the surface direction itself, so the
## mask lines up with to_world() whatever the sphere's own UVs are.
const SEA := Color("142030")
const LAND := Color("24384c")

func _globe_material() -> Material:
	var mask: Texture2D = load("res://data/land_mask.png") if ResourceLoader.exists("res://data/land_mask.png") else null
	if mask == null:
		var gm := StandardMaterial3D.new()
		gm.albedo_color = SEA
		gm.roughness = 0.9
		return gm
	var sh := Shader.new()
	sh.code = """
shader_type spatial;
uniform sampler2D land : filter_linear, repeat_enable;
uniform vec3 sea_col : source_color;
uniform vec3 land_col : source_color;
varying vec3 dir;
void vertex() { dir = normalize(VERTEX); }
void fragment() {
	vec3 d = normalize(dir);
	float lat = asin(clamp(d.y, -1.0, 1.0));
	float lon = atan(d.x, d.z);
	vec2 uv = vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.1415927);
	float k = textureLod(land, uv, 0.0).r;
	ALBEDO = mix(sea_col, land_col, k);
	ROUGHNESS = 0.9;
}
"""
	var m := ShaderMaterial.new()
	m.shader = sh
	m.set_shader_parameter("land", mask)
	m.set_shader_parameter("sea_col", SEA)
	m.set_shader_parameter("land_col", LAND)
	return m


func _build_world() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("070a0f")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("44526a")
	env.ambient_light_energy = 0.7
	env.glow_enabled = true
	env.glow_intensity = 0.9
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-30, 40, 0)
	sun.light_energy = 0.8
	add_child(sun)

	var globe := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = R
	sm.height = R * 2
	sm.radial_segments = 96
	sm.rings = 48
	globe.mesh = sm
	globe.material_override = _globe_material()
	add_child(globe)

	# Graticule every 10°, equator and prime meridian brighter.
	var im := ImmediateMesh.new()
	var lm := StandardMaterial3D.new()
	lm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	lm.vertex_color_use_as_albedo = true
	lm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	im.surface_begin(Mesh.PRIMITIVE_LINES, lm)
	for lat in range(-80, 90, 10):
		var c := Color(0.45, 0.6, 0.75, 0.5 if lat == 0 else 0.16)
		for k in 120:
			for t in [k, k + 1]:
				im.surface_set_color(c)
				im.surface_add_vertex(to_world(lat, -180.0 + t * 3.0, R + 0.3))
	for lon in range(-180, 180, 10):
		var c := Color(0.45, 0.6, 0.75, 0.5 if lon == 0 else 0.16)
		for k in 60:
			for t in [k, k + 1]:
				im.surface_set_color(c)
				im.surface_add_vertex(to_world(-90.0 + t * 3.0, lon, R + 0.3))
	im.surface_end()
	var grat := MeshInstance3D.new()
	grat.mesh = im
	add_child(grat)

	listener = MeshInstance3D.new()
	var cap := CapsuleMesh.new()
	cap.radius = 2.2
	cap.height = 7.0
	listener.mesh = cap
	var lmat := StandardMaterial3D.new()
	lmat.albedo_color = ACCENT
	lmat.emission_enabled = true
	lmat.emission = ACCENT
	lmat.emission_energy_multiplier = 1.0
	listener.material_override = lmat
	add_child(listener)

	arcs = MeshInstance3D.new()
	arcs.mesh = ImmediateMesh.new()
	var am := StandardMaterial3D.new()
	am.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	am.vertex_color_use_as_albedo = true
	am.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	am.cull_mode = BaseMaterial3D.CULL_DISABLED
	arcs.material_override = am
	add_child(arcs)

	camera = Camera3D.new()
	camera.fov = 50
	camera.far = 4000
	add_child(camera)


func _build_beacons() -> void:
	# All 614 beacons in one MultiMesh, tinted by their song's mood.
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	var cyl := CylinderMesh.new()
	cyl.top_radius = 1.4
	cyl.bottom_radius = 2.0
	cyl.height = 6.0
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.emission_enabled = true
	mat.emission = Color(0.25, 0.25, 0.25)
	cyl.material = mat
	mm.mesh = cyl
	var beacons := player.field.beacons
	mm.instance_count = beacons.size()
	for i in beacons.size():
		var b: Dictionary = beacons[i]
		mm.set_instance_transform(i, _surface_xform(b.pos.y, b.pos.x, 3.0))
		mm.set_instance_color(i, MOOD_COLOR.get(player.songs[b.id].get("mood", ""), Color.WHITE))
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	add_child(mmi)
	for i in 3:
		var hl := MeshInstance3D.new()
		var hc := CylinderMesh.new()
		hc.top_radius = 2.0
		hc.bottom_radius = 2.8
		hc.height = 10.0
		hl.mesh = hc
		var hm := StandardMaterial3D.new()
		hm.emission_enabled = true
		hl.material_override = hm
		add_child(hl)
		highlights.append(hl)
		var halo := MeshInstance3D.new()
		var q := QuadMesh.new()
		q.size = Vector2.ONE
		halo.mesh = q
		var gm := StandardMaterial3D.new()
		gm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		gm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		gm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		gm.albedo_texture = _glow_texture()
		gm.cull_mode = BaseMaterial3D.CULL_DISABLED
		gm.no_depth_test = true # drawn over the surface it stands on (hidden by hand round the back)
		halo.material_override = gm
		halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(halo)
		halos.append(halo)
		var lab := Label3D.new()
		lab.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		lab.font_size = 48
		lab.pixel_size = 0.06
		lab.outline_size = 10
		lab.outline_modulate = Color("070a0f")
		lab.no_depth_test = true
		add_child(lab)
		labels.append(lab)


## A transform standing on the surface at lat/lon, `lift` units up, y along the normal.
func _surface_xform(lat: float, lon: float, lift: float) -> Transform3D:
	var up := to_world(lat, lon, 1.0)
	var east := Vector3.UP.cross(up)
	if east.length() < 1e-4:
		east = Vector3.RIGHT
	east = east.normalized()
	var north := up.cross(east).normalized()
	return Transform3D(Basis(east, up, -north), up * (R + lift))


## Markers are sized for the whole globe; up close they shrink with the camera.
func _k() -> float:
	var a := minf(1.0, altitude / 90.0)
	return a * clampf(a * 3.0, 0.25, 1.0)


func _process(delta: float) -> void:
	# Following a flight: the plane drives the listener. Walking pauses, but the
	# view stays yours: drag to turn, pinch to zoom, tap the plane for its card.
	if mine.flight.active():
		var fp := mine.flight.position()
		input.enabled = false
		input.position = player.pos
		if not fp.is_empty():
			player.set_position(Vector2(fp.lon, fp.lat))
	elif not input.enabled and walks.replay.is_empty():
		input.enabled = true
		input.jump_to(player.pos)
	var p := player.pos # (lon, lat)
	var up := to_world(p.y, p.x, 1.0)
	var k := _k()
	listener.transform = _surface_xform(p.y, p.x, 3.5 * k).scaled_local(Vector3.ONE * k)
	# Following a flight: a plane on its heading instead of the listener's marker.
	var flying := mine.flight.active()
	plane.visible = flying
	listener.visible = not flying
	if flying:
		# White while the plane is seen, red while it's out of sight (it glides on).
		var want := PLANE_SEEN if mine.flight.tracked() else PLANE_LOST
		_plane_mat.albedo_color = _plane_mat.albedo_color.lerp(want, minf(1.0, delta * 4.0))
		_plane_mat.emission = _plane_mat.albedo_color
		# Up in the air: riding just above its route's arc when the route is known,
		# else well clear of the ground.
		var xf := _surface_xform(p.y, p.x, _plane_height(p))
		var nose := _along_route(p)
		if nose != Vector3.ZERO: # along the green arc, climb and descent included
			xf.basis = Basis.looking_at(nose, up)
		else: # no route: level, on the reported track
			xf.basis = xf.basis * Basis(Vector3.UP, -deg_to_rad(float(mine.flight.fix.get("track", 0.0))))
		plane.transform = xf.scaled_local(Vector3.ONE * 2.6 * k)
	_draw_route(flying)
	camera.near = clampf(altitude * 0.01, 0.0005, 0.05)
	input.space.walk_speed = speed.mps / 111320.0 # the speed button's m/s, for real (degrees of latitude per second)
	_draw_user_beacons()
	_redraw_coasts()
	_draw_trail()
	# Camera: above and a little south of the listener (or of the spot the globe
	# was turned to), north at the top of the screen.
	if _free:
		_view += Vector2(_spin.x / maxf(0.2, cos(deg_to_rad(_view.y))), _spin.y) * delta
		_view.y = clampf(_view.y, -85.0, 85.0)
		_view.x = wrapf(_view.x, -180.0, 180.0)
		_spin *= exp(-2.5 * delta)
		up = to_world(_view.y, _view.x, 1.0)
	travel.set_back_visible(_free)
	var east := Vector3.UP.cross(up)
	if east.length() < 1e-3:
		east = _cam_basis.x if _cam_basis.x != Vector3.ZERO else Vector3.RIGHT
	east = east.normalized()
	var north := up.cross(east).normalized()
	_cam_basis = Basis(east, north, up)
	var cam_pos := up * (R + altitude) - north * altitude * 0.55
	camera.position = camera.position.lerp(cam_pos, minf(1.0, delta * 5.0)) if camera.position.length() > 1.0 else cam_pos
	camera.look_at(up * R + north * altitude * 0.1, north)
	_update_active()
	_draw_arcs()
	hud.help_text = "WASD walk · drag to turn · long-press or right-click to go · 1-9 cities · T auto-walk%s · wheel zoom · G grid%s" % [" (on)" if input.wander else "", ("  ·  " + _status) if _status != "" else ""]
	if _shot != "":
		_frames -= 1
		if _frames <= 0:
			DirAccess.make_dir_recursive_absolute(_shot.get_base_dir())
			get_viewport().get_texture().get_image().save_png(_shot)
			print("screenshot: ", _shot)
			get_tree().quit()


## A soft round glow: white in the middle, fading to nothing at the edge.
static func _glow_texture() -> Texture2D:
	var g := Gradient.new()
	g.offsets = PackedFloat32Array([0.0, 0.25, 0.6, 1.0])
	g.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 0.55), Color(1, 1, 1, 0.12), Color(1, 1, 1, 0)])
	var t := GradientTexture2D.new()
	t.gradient = g
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(1.0, 0.5)
	t.width = 128
	t.height = 128
	return t


## The beacons driving the music glow by how much each one drives it: the
## pillar lights up and a halo around it grows and brightens with its share.
## Your own beacons (slim pillars on their grids) get a glow their own size.
func _update_active() -> void:
	for i in 3: # the three loudest (the player sorts both layers loudest first)
		var hl: MeshInstance3D = highlights[i]
		var halo: MeshInstance3D = halos[i]
		var lab: Label3D = labels[i]
		if i >= player.active.size() or float(player.active[i].w) < 0.01:
			hl.visible = false
			halo.visible = false
			lab.visible = false
			continue
		var a: Dictionary = player.active[i]
		var w := float(a.w)
		var col: Color = MOOD_COLOR.get(a.song.get("mood", ""), Color.WHITE)
		var lead := 1.0 if a.id == player.harmony.id else 0.0 # the beacon setting the key
		var size := _beacon_size(a)
		hl.visible = true
		hl.transform = _surface_xform(a.beacon.pos.y, a.beacon.pos.x, size.y * 0.55)
		# The pillar a touch wider and taller than the beacon, lit by its share.
		hl.scale = Vector3(size.x * (1.05 + 0.35 * w) / 2.8, size.y * (1.05 + 0.25 * w) / 10.0, size.x * (1.05 + 0.35 * w) / 2.8)
		var m: StandardMaterial3D = hl.material_override
		m.albedo_color = col
		m.emission = col
		# Up close on your own grid a bright pillar blooms across the whole screen: gentler there.
		m.emission_energy_multiplier = (0.35 + 1.1 * w + 0.3 * lead) if String(a.id).begins_with(MyBeacons.UID) else (0.6 + 4.5 * w + lead)
		var top := to_world(a.beacon.pos.y, a.beacon.pos.x, R + size.y * 0.7)
		# Round the back of the globe it would show through: hide it there.
		halo.visible = top.normalized().dot((camera.global_position - top).normalized()) > -0.05
		var own := String(a.id).begins_with(MyBeacons.UID)
		# Across: on your grids, from about two to six beacon spacings; out on the
		# world, a few pillar widths. Never more than a slice of the view.
		var across := 2.8 * _k() * (10.0 + 24.0 * w)
		if own:
			var e: Dictionary = a.beacon.entry
			var unit := R / (BeaconField.EARTH_RADIUS_KM * 1000.0)
			across = minf(float(e.get("spacingM", 500)) * unit * (2.5 + 7.0 * w), altitude * 0.35)
		# Facing the camera (turned by hand: a billboard here dropped the scale).
		halo.global_transform = Transform3D(camera.global_transform.basis.orthonormalized().scaled(Vector3.ONE * across), top)
		var gm: StandardMaterial3D = halo.material_override
		var glow := 0.3 + 0.7 * w
		gm.albedo_color = Color(col.r, col.g, col.b, clampf(glow + 0.1 * lead, 0.0, 1.0))
		# Neighbouring beacons' labels mustn't collide: name and share only (the
		# panel has the coordinates), quieter ones smaller and lower.
		lab.visible = a.w >= 0.03
		lab.position = to_world(a.beacon.pos.y, a.beacon.pos.x, R + maxf((14.0 + 10.0 * a.w) * _k(), altitude * 0.04)) # above the pillars at any zoom
		# The same size on screen at every zoom (it shrank to specks up close).
		lab.fixed_size = true
		lab.pixel_size = 0.0011 * (0.72 + 0.3 * a.w)
		lab.text = "%s\n%d%%" % [a.song.title, roundi(a.w * 100)]
		# Two labels that would land on top of each other: the quieter one stacks above.
		lab.offset = Vector2.ZERO
		var here := camera.unproject_position(lab.position)
		var stack := 0
		for j in i:
			var other: Label3D = labels[j]
			var there := camera.unproject_position(other.position)
			if other.visible and absf(there.x - here.x) < 240.0 and absf(there.y - here.y) < 80.0:
				stack += 1
		lab.offset = Vector2(0, 125.0 * stack)
		lab.modulate = Color.WHITE.lerp(col, 0.35)


## A beacon's width (x) and height (y) on the globe right now, in scene units:
## the global beacons' pillars, or one of your own beacons' slim ones.
func _beacon_size(a: Dictionary) -> Vector2:
	var e = a.beacon.get("entry")
	if e is Dictionary and String(a.id).begins_with(MyBeacons.UID):
		var unit := R / (BeaconField.EARTH_RADIUS_KM * 1000.0)
		var gen: bool = e.kind == "gen" or e.kind == "edited"
		var sw: float = minf((float(e.get("spacingM", 500)) * 0.16 if gen else 60.0) * unit, altitude * 0.02)
		return Vector2(sw * 2.8 / 2.0, sw * (3.2 if gen else 5.0))
	return Vector2(2.8 * _k(), 10.0 * _k())


func _draw_arcs() -> void:
	var im: ImmediateMesh = arcs.mesh
	im.clear_surfaces()
	if player.active.is_empty():
		return
	var from := to_world(player.pos.y, player.pos.x, 1.0)
	im.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
	for a in player.active:
		var to := to_world(a.beacon.pos.y, a.beacon.pos.x, 1.0)
		var col: Color = MOOD_COLOR.get(a.song.get("mood", ""), Color.WHITE)
		col.a = 0.3 + 0.7 * float(a.w)
		var width := (0.4 + 2.5 * float(a.w)) * _k()
		var n := 24
		for k in n:
			var p0 := from.slerp(to, float(k) / n)
			var p1 := from.slerp(to, float(k + 1) / n)
			var side := (p1 - p0).cross(p0).normalized() * width
			var q0 := p0 * (R + _k())
			var q1 := p1 * (R + _k())
			for v in [q0 - side, q0 + side, q1 + side, q0 - side, q1 + side, q1 - side]:
				im.surface_set_color(col)
				im.surface_add_vertex(v)
	im.surface_end()


func _parse_args() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot="):
			_shot = a.trim_prefix("--shot=")
		elif a.begins_with("--frames="):
			_frames = int(a.trim_prefix("--frames="))
		elif a.begins_with("--at="):
			var ll := a.trim_prefix("--at=").split(",")
			input.jump_to(Vector2(float(ll[1]), float(ll[0])))
		elif a.begins_with("--alt="):
			altitude = float(a.trim_prefix("--alt="))
		elif a.begins_with("--flight="):
			_follow_flight_dev(a.trim_prefix("--flight="))
		elif a == "--wander":
			input.wander = true
		elif a == "--remix-open": # dev: the Remix window
			get_tree().create_timer(0.6).timeout.connect(func(): hud.remix_ui.set_open(true, false))
		elif a == "--remix-demo": # dev: Remix on with a few dials turned (not saved)
			get_tree().create_timer(0.3).timeout.connect(func():
				var r := Remix.defaults()
				r.on = true; r.energy = 0.4; r.brightness = 0.3; r.space = 0.5; r.mood = -0.5; r.key = 2
				r.parts.lead.swap = Remix.SWAPS.lead.find("sample:flute")
				r.parts.pluck.swap = Remix.SWAPS.pluck.find("model:bell")
				var saved = FieldPrefs.get_value("remix", {})
				player.set_remix(r)
				FieldPrefs.set_value("remix", saved))
		elif a == "--menu": # dev: the Options panel
			get_tree().create_timer(0.3).timeout.connect(func(): menu.set_open(true, false))
		elif a == "--speed-open": # dev: the Wander pop-up
			get_tree().create_timer(0.3).timeout.connect(func(): speed.set_open(true, false))
		elif a == "--fake-flight": # dev: a plane over the listener, no network (for looking at it)
			get_tree().create_timer(0.2).timeout.connect(func():
				# London Heathrow to New York JFK, a third of the way across.
				var o := Vector2(-0.46, 51.47)
				var d := Vector2(-73.78, 40.64)
				var w := to_world(o.y, o.x, 1.0).slerp(to_world(d.y, d.x, 1.0), 0.35)
				var lat := rad_to_deg(asin(w.y))
				var lon := rad_to_deg(atan2(w.x, w.z))
				mine.flight._last_poll = FlightFollow.now_s() + 3600.0
				mine.flight.fix = {"found": true, "lat": lat, "lon": lon, "gs_kt": 0.0, "track": FlightFollow.bearing(lat, lon, d.y, d.x), "at": FlightFollow.now_s() + 3600.0, "seen_pos": 0.0, "alt_ft": 35000.0, "flight": "TST1", "hex": "test"}
				mine.flight.route = {"o": o, "d": d}
				input.jump_to(Vector2(lon, lat)))
		elif a == "--drafts-demo":
			_drafts_demo()
		elif a.begins_with("--card="): # dev: the Jump / Move card for lat,lon (after a frame, once the camera is placed)
			var cl := a.trim_prefix("--card=").split(",")
			var at := Vector2(float(cl[1]), float(cl[0]))
			get_tree().create_timer(0.5).timeout.connect(func(): _offer(at, _tap_km() * 0.5, false))
		elif a == "--random-flight": # dev: ride along with a random flight, then show its card
			menu.follow_random_flight()
			get_tree().create_timer(7.0).timeout.connect(func(): flight_card.open())
		elif a.begins_with("--gen="): # dev: generate a grid (spacing m) at --fakegps, as the button does
			var sp := int(a.trim_prefix("--gen="))
			get_tree().create_timer(0.4).timeout.connect(func():
				mine.set_open(true, false)
				mine._need_fix("generate", [sp, BeaconDrafts.DEFAULT_HALF]))
		elif a == "--hud-open": # dev: the readout unfolded
			get_tree().create_timer(0.2).timeout.connect(func(): hud.set_collapsed(false))
		elif a == "--trail-demo": # dev: a walked stretch, a jump, another stretch
			get_tree().create_timer(0.3).timeout.connect(func():
				for i in 12:
					player.pos = Vector2(-100.0 + i * 0.5, 34.0 + sin(i * 0.6) * 0.4)
					walks._add_trail()
				walks.mark_jump()
				for i in 8:
					player.pos = Vector2(-90.0 + i * 0.5, 38.0)
					walks._add_trail()
				input.jump_to(player.pos))
		elif a.begins_with("--turn="): # dev: turn the view by dx,dy pixels
			var tl := a.trim_prefix("--turn=").split(",")
			get_tree().create_timer(0.3).timeout.connect(func(): _turn(Vector2(float(tl[0]), float(tl[1]))))
		elif a == "--play":
			Transport.metronome_on = false
			Transport.count_in_bars = 0
			Transport.start()


# ---------------------------------------------------------------- the plane you're riding with

## The route's arc: up off the globe along the great circle, highest midway,
## at most a third of the view's height so it stays on screen up close.
func _arc_height(o: Vector3, d: Vector3) -> float:
	return minf(0.17 * R * o.angle_to(d), altitude * 0.35)


## How far along its route the plane is, 0..1 (`o`, `d`, `here`: unit vectors).
static func _route_t(o: Vector3, d: Vector3, here: Vector3) -> float:
	var a := o.angle_to(here)
	return clampf(a / maxf(1e-6, a + here.angle_to(d)), 0.0, 1.0)


## How high above the ground the followed plane flies (scene units): just above
## its route's arc, or clear of the ground when no route is known.
func _plane_height(p: Vector2) -> float:
	var k := _k()
	var r: Dictionary = mine.flight.route
	if r.is_empty():
		return maxf(7.0 * k, altitude * 0.05)
	var o := to_world(r.o.y, r.o.x, 1.0)
	var d := to_world(r.d.y, r.d.x, 1.0)
	return _arc_height(o, d) * sin(PI * _route_t(o, d, to_world(p.y, p.x, 1.0))) + 3.5 * k


## The way the green arc runs beside the plane, toward the destination: up while
## it climbs, down while it descends. Zero when no route is known.
func _along_route(p: Vector2) -> Vector3:
	var r: Dictionary = mine.flight.route
	if r.is_empty():
		return Vector3.ZERO
	var o := to_world(r.o.y, r.o.x, 1.0)
	var d := to_world(r.d.y, r.d.x, 1.0)
	var here := to_world(p.y, p.x, 1.0)
	var flat := o.cross(d).cross(here).normalized() # parallel to the great circle, also a little off it
	if flat == Vector3.ZERO:
		return Vector3.ZERO
	var t := _route_t(o, d, here)
	var h := _arc_height(o, d)
	# The slope of the arc _draw_route draws: height h * sin(PI * t) over the angle o to d.
	return (flat * o.angle_to(d) * (R + h * sin(PI * t)) + here * h * PI * cos(PI * t)).normalized()


## The green arc from the flight's origin to its destination, and a faint line
## from the plane down to the ground (where you are, and what you hear).
func _draw_route(flying: bool) -> void:
	var im: ImmediateMesh = route_arc.mesh
	im.clear_surfaces()
	var r: Dictionary = mine.flight.route if flying else {}
	if r.is_empty():
		return
	var o := to_world(r.o.y, r.o.x, 1.0)
	var d := to_world(r.d.y, r.d.x, 1.0)
	var h := _arc_height(o, d)
	var w := clampf(altitude * 0.0035, 0.0004, 0.9) # half-width, about the same on screen at any zoom
	var n := 96
	im.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
	var pts := []
	for i in n + 1:
		var t := float(i) / n
		pts.append(o.slerp(d, t) * (R + h * sin(PI * t) + 0.002))
	for i in n:
		var p0: Vector3 = pts[i]
		var p1: Vector3 = pts[i + 1]
		var along := (p1 - p0).normalized()
		var flat := along.cross(p0.normalized()) * w # a ribbon lying flat…
		var stand := p0.normalized() * w # …and one standing up, so it reads from any angle
		for side in [flat, stand]:
			for v in [p0 - side, p0 + side, p1 + side, p0 - side, p1 + side, p1 - side]:
				im.surface_add_vertex(v)
	# The drop line from the plane to the ground.
	var g := to_world(player.pos.y, player.pos.x, R)
	var top := plane.global_position
	var dl := (top - g).cross(g.normalized()).normalized() * w * 0.4
	if dl.length() < 1e-9:
		dl = g.normalized().cross(Vector3.UP).normalized() * w * 0.4
	for v in [g - dl, g + dl, top + dl, g - dl, top + dl, top - dl]:
		im.surface_add_vertex(v)
	im.surface_end()


## A smooth little airliner (PlaneModel), nose along -z, lit by the sun and
## glowing a little so it still reads at night and from far away.
func _make_plane() -> Node3D:
	var root := Node3D.new()
	root.name = "Plane"
	var mat := StandardMaterial3D.new()
	mat.albedo_color = PLANE_SEEN
	mat.metallic = 0.25
	mat.roughness = 0.35
	mat.emission_enabled = true
	mat.emission = PLANE_SEEN
	mat.emission_energy_multiplier = 0.45
	mat.rim_enabled = true # a bright edge, so the shape reads against the globe
	mat.rim = 0.6
	mat.rim_tint = 0.3
	_plane_mat = mat
	var m := MeshInstance3D.new()
	m.mesh = PlaneModel.build()
	m.material_override = mat
	root.add_child(m)
	root.visible = false
	return root


## Whether a tap (lon, lat) landed on the plane: within about 50 px of it on screen.
func _near_plane(at: Vector2) -> bool:
	var here := camera.unproject_position(plane.global_position)
	var tap := camera.unproject_position(to_world(at.y, at.x, R))
	return here.distance_to(tap) < 50.0 * (FieldMenu.PHONE_SCALE if BuildInfo.is_phone() else 1.0)


# ---------------------------------------------------------------- turning the globe, Jump and Move

var travel: TravelUi
var speed: SpeedUi
var _marker: MeshInstance3D
var plane: Node3D # shown instead of the listener while following a flight
var route_arc: MeshInstance3D # the followed flight's route, origin to destination
var _plane_mat: StandardMaterial3D
const PLANE_SEEN := Color("ffb547") # amber: the app can see the plane
const PLANE_LOST := Color(1.0, 0.25, 0.22) # red: no fresh data, gliding on its last course
var flight_card: FlightCard
var _free := false # the view was turned away from the listener
var _view := Vector2(-0.128, 51.507) # what the camera looks at while free (lon, lat)
var _spin := Vector2.ZERO # a flick's turning speed, (lon, lat) degrees per second


## Degrees of the globe under one screen pixel at this zoom.
func _deg_per_px() -> float:
	var h := maxf(1.0, get_viewport().get_visible_rect().size.y)
	return rad_to_deg(altitude * 2.0 * tan(deg_to_rad(camera.fov * 0.5)) / R) / h


## How close (km) a tap must be to a beacon to mean it: about 40 px.
func _tap_km() -> float:
	return deg_to_rad(_deg_per_px() * 40.0 * (FieldMenu.PHONE_SCALE if BuildInfo.is_phone() else 1.0) * 0.5) * BeaconField.EARTH_RADIUS_KM


## One finger dragging turns the globe under it.
func _turn(rel: Vector2) -> void:
	if not _free:
		_free = true
		_view = player.pos
	_spin = Vector2.ZERO
	var k := _deg_per_px()
	_view.y = clampf(_view.y + rel.y * k, -85.0, 85.0)
	_view.x = wrapf(_view.x - rel.x * k / maxf(0.2, cos(deg_to_rad(_view.y))), -180.0, 180.0)


## The card for a place (a tapped beacon only opens it when the tap was on one).
func _offer(pos: Vector2, snap_km: float, beacon_only: bool, screen := Vector2(-1, -1)) -> void:
	var d := TravelUi.describe(player, pos, snap_km)
	if beacon_only and d.pos == pos:
		return
	var world := to_world(d.pos.y, d.pos.x, R + 0.6 * _k())
	if screen.x < 0.0:
		screen = camera.unproject_position(world)
	_marker.position = world
	_marker.scale = Vector3.ONE * 1.6 * _k()
	_marker.visible = true
	var secs := ListenerInput.travel_seconds(input.space, player.pos, d.pos)
	travel.open(screen, d.pos, d.title, "%s · Move takes %s" % [d.detail, TravelUi.duration(secs)], d.song)


func _go(kind: String, pos: Vector2) -> void:
	_marker.visible = false
	input.wander = false # going somewhere on purpose ends auto-walk
	if mine.flight.active():
		menu.stop_flight() # you chose to go somewhere else
	if not walks.replay.is_empty():
		walks.stop_replay(true)
	input.enabled = true
	_stop_following("Went somewhere else, so the globe stopped following your location.")
	_free = false
	if kind == "jump":
		input.jump_to(pos)
	else:
		input.travel_to(pos, ListenerInput.travel_seconds(input.space, player.pos, pos))
		_status = "Moving… tap to stop"


func _stop_following(why: String) -> void:
	if FieldPrefs.follow():
		FieldPrefs.set_value("follow", false)
		menu.set_follow(false)
		menu.set_status(why)


# ---------------------------------------------------------------- following the device's location

var _followed := false # had a fix since following started


## "Follow my location" (Options) on the globe: the listener stands where the
## device is and moves with it; the first fix zooms in close. Paused while
## following a flight. Same setting as the local grid's.
func _start_follow() -> void:
	mine.geo.located.connect(_on_located)
	mine.geo.unavailable.connect(func(reason: String):
		if _centering:
			_centering = false
			menu.set_status("Can't find you: %s" % reason)
		elif FieldPrefs.follow():
			menu.set_status("Can't follow your location: %s" % reason))
	# Following your location, following a flight and wandering each drive the
	# listener, so turning one on turns the other two off.
	menu.follow_changed.connect(func(on: bool):
		_followed = false
		if on:
			input.wander = false
			if mine.flight.active():
				menu.stop_flight()
			menu.set_status("Finding you… (allow location if Android asks)")
			mine.geo.start()
		else:
			menu.set_status("Not following your location: walk anywhere."))
	menu.center_requested.connect(func():
		# Going to where you are: wandering and a followed flight stop (they move you).
		input.wander = false
		if mine.flight.active():
			menu.stop_flight()
		_followed = false
		_centering = true
		menu.set_status("Finding you…")
		mine.geo.start())
	input.wander_changed.connect(func(on: bool):
		if not on:
			return
		_stop_following("Wandering, so the globe stopped following your location.")
		if mine.flight.active():
			menu.stop_flight())
	if FieldPrefs.follow():
		mine.geo.start()


var _centering := false # "Center on me": one jump even when not following


func _on_located(lat: float, lon: float, accuracy_m: float) -> void:
	if not (FieldPrefs.follow() or _centering) or mine.flight.active():
		return
	if _centering:
		_free = false # bring the camera back to you, even if you'd turned the globe away
	_centering = false
	if not _followed:
		_followed = true
		_go_to(lat, lon, 30.0)
		menu.set_status("Centered on you (accurate to %d m).%s" % [roundi(accuracy_m), " Following your location." if FieldPrefs.follow() else ""])
	else:
		input.jump_to(Vector2(lon, lat))


# ---------------------------------------------------------------- my beacons on the globe

func _go_to(lat: float, lon: float, span_km: float) -> void:
	input.jump_to(Vector2(lon, lat))
	if span_km > 0.0:
		altitude = clampf(span_km / BeaconField.EARTH_RADIUS_KM * R * 1.1, MIN_ALT, 900.0)


func _build_user_beacons() -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	# Slim tapered pillars, like the global beacons (they were cubes the size of the spacing).
	var box := CylinderMesh.new()
	box.top_radius = 0.32
	box.bottom_radius = 0.5
	box.height = 1.0
	box.radial_segments = 10
	box.rings = 1
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.emission_enabled = true
	mat.emission = Color(0.3, 0.3, 0.3)
	box.material = mat
	mm.mesh = box
	user_mesh = MultiMeshInstance3D.new()
	user_mesh.multimesh = mm
	add_child(user_mesh)
	coasts = MeshInstance3D.new()
	coasts.mesh = ImmediateMesh.new()
	var cm := StandardMaterial3D.new()
	cm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	cm.albedo_color = Color(0.64, 0.74, 0.88, 0.62)
	cm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	cm.cull_mode = BaseMaterial3D.CULL_DISABLED
	coasts.material_override = cm
	add_child(coasts)
	var parsed = JSON.parse_string(FileAccess.get_file_as_string("res://data/coastlines.json"))
	_coast_lines = parsed.get("lines", []) if parsed is Dictionary else []
	outlines = MeshInstance3D.new()
	outlines.mesh = ImmediateMesh.new()
	var lm := StandardMaterial3D.new()
	lm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	lm.vertex_color_use_as_albedo = true
	outlines.material_override = lm
	add_child(outlines)


## Redraws your beacons near the listener when they change or you travel far.
func _draw_user_beacons() -> void:
	var pool: Dictionary = mine.drafts.pool
	var p := player.pos
	if is_same(pool, _drawn_pool) and absf(p.x - _drawn_at.x) < 1.0 and absf(p.y - _drawn_at.y) < 1.0 and absf(altitude / maxf(_drawn_alt, 1e-6) - 1.0) < 0.15:
		return
	_drawn_pool = pool
	_drawn_at = p
	_drawn_alt = altitude
	var near := []
	for e in pool.playing:
		if absf(e.lat - p.y) < 3.0 and absf(BeaconDrafts._wrap180(e.lon - p.x)) < 3.0:
			near.append(e)
	if near.size() > 8000:
		near.resize(8000)
	var mm := user_mesh.multimesh
	mm.instance_count = near.size()
	var unit := R / (BeaconField.EARTH_RADIUS_KM * 1000.0) # scene units per meter
	for i in near.size():
		var e: Dictionary = near[i]
		var gen: bool = e.kind == "gen" or e.kind == "edited"
		# Width from the spacing, but never more than a marker on screen at this zoom.
		var s: float = minf((float(e.spacingM) * 0.16 if gen else 60.0) * unit, altitude * 0.02)
		var hgt: float = s * (3.2 if gen else 5.0)
		var xf := _surface_xform(e.lat, e.lon, hgt * 0.5)
		xf.basis = xf.basis.scaled_local(Vector3(s, hgt, s))
		mm.set_instance_transform(i, xf)
		var mood: Color = MOOD_COLOR.get(mine.drafts.song_of(e).get("mood", ""), Color.WHITE)
		mm.set_instance_color(i, mood.lerp(Color(e.tint), 0.35))
	var im: ImmediateMesh = outlines.mesh
	im.clear_surfaces()
	if mine.drafts.doc.grids.is_empty():
		return
	im.surface_begin(Mesh.PRIMITIVE_LINES)
	for g in mine.drafts.doc.grids:
		var corners := BeaconDrafts.grid_outline(g)
		var col := Color(g.tint)
		col.a = 1.0 if g.on else 0.35
		for c in 4:
			var a: Dictionary = corners[c]
			var b: Dictionary = corners[(c + 1) % 4]
			for t in 8:
				for q in [t, t + 1]:
					im.surface_set_color(col)
					im.surface_add_vertex(to_world(lerpf(a.lat, b.lat, q / 8.0), lerpf(a.lon, b.lon, q / 8.0), R + 0.002))
	im.surface_end()


## Dev: a demo grid, planted song and map around --fakegps (for screenshots). Never saved.
func _drafts_demo() -> void:
	var d := mine.drafts
	d.path = ""
	if mine.fix.is_empty():
		mine.fix = {"lat": 30.2672, "lon": -97.7431, "accuracy": 10.0, "at": INF, "fake": true}
	d.doc = BeaconDrafts.empty_doc()
	d.doc.grids.append(d.make_grid(mine.fix.lat, mine.fix.lon, 500))
	var m := d.make_map("Lakeside walk")
	d.add_map_beacon(m, mine.fix.lat + 0.02, mine.fix.lon - 0.03, 1500)
	d.doc.maps.append(m)
	d.plant_song(mine.fix.lat, mine.fix.lon, SongGen.generate("demo:planted"), 800)
	mine._changed()
	mine._panel.visible = true
	_go_to(mine.fix.lat + 0.002, mine.fix.lon + 0.003, 14.0)


# ---------------------------------------------------------------- walks: trail

var walks: BeaconWalks
var trail_mesh: MeshInstance3D


func _build_walks() -> void:
	walks = BeaconWalks.new()
	walks.player = player
	input.jumped.connect(func(_a, _b): walks.mark_jump())
	walks.input = input
	add_child(walks)
	trail_mesh = MeshInstance3D.new()
	trail_mesh.mesh = ImmediateMesh.new()
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.vertex_color_use_as_albedo = true
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED # jump ribbons face either way
	trail_mesh.material_override = m
	add_child(trail_mesh)


## The trail (and a replaying walk's path) as lines just above the surface.
## The coastlines keep the same width on screen as you zoom: rebuilt when the
## zoom changes by a tenth. (The US is drawn like every other coast; beacons
## can be made anywhere now.)
func _redraw_coasts() -> void:
	if _coast_k > 0.0 and absf(altitude / _coast_k - 1.0) < 0.1:
		return
	_coast_k = altitude
	_draw_coasts(_k())


## The continents as thin solid ribbons, rebuilt as you zoom (see _redraw_coasts).
func _draw_coasts(k: float) -> void:
	var im: ImmediateMesh = coasts.mesh
	im.clear_surfaces()
	if _coast_lines.is_empty():
		return
	var w := clampf(altitude * 0.004, 0.0003, 0.5)
	var lift := maxf(0.00025, 0.12 * k)
	im.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
	for line in _coast_lines:
		var prev := Vector3.ZERO
		var first := true
		for pt in line:
			var v := to_world(float(pt[1]), float(pt[0]), R + lift)
			if not first:
				var side := (v - prev).cross(v.normalized()).normalized() * w
				for q in [prev - side, prev + side, v + side, prev - side, v + side, v - side]:
					im.surface_add_vertex(q)
			prev = v
			first = false
	im.surface_end()


func _draw_trail() -> void:
	var im: ImmediateMesh = trail_mesh.mesh
	im.clear_surfaces()
	var lift := maxf(0.0005, 0.3 * _k())
	var any := false
	var jumps := []
	for line in walks.lines():
		if line.get("jump", false):
			jumps.append(line) # drawn after the walked lines, as ribbons
			continue
		var prev = null
		for pt in line.pts:
			var here := to_world(float(pt.p.lat), float(pt.p.lon), R + lift)
			if prev != null and (here - prev).length() < R * 0.2:
				if not any:
					im.surface_begin(Mesh.PRIMITIVE_LINES)
					any = true
				var col: Color = Color.WHITE if line.replay else MOOD_COLOR.get(pt.m, Color(0.7, 0.7, 0.7))
				col.a = 0.6 if line.replay else 0.9
				for v in [prev, here]:
					im.surface_set_color(col)
					im.surface_add_vertex(v)
			prev = here
	if any:
		im.surface_end()
	# A jump's gap: grey dashes along the great circle (over the surface, not
	# through the Earth), wide enough to read at any zoom.
	if not jumps.is_empty():
		im.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
		var w := clampf(altitude * 0.004, 0.0003, 0.5)
		var gcol := Color(0.8, 0.83, 0.88, 0.85)
		for line in jumps:
			var ga := Vector2(float(line.pts[0].p.lon), float(line.pts[0].p.lat))
			var gb := Vector2(float(line.pts[1].p.lon), float(line.pts[1].p.lat))
			var span := input.space.distance(ga, gb) # km
			var dash_km := maxf(0.05, altitude / R * BeaconField.EARTH_RADIUS_KM * 0.025) # about 2.5% of the view
			var n := clampi(int(span / dash_km), 2, 600)
			for k in range(0, n, 2):
				var v0 := to_world(input.space.interp(ga, gb, float(k) / n).y, input.space.interp(ga, gb, float(k) / n).x, R + lift)
				var q1 := input.space.interp(ga, gb, float(k + 1) / n)
				var v1 := to_world(q1.y, q1.x, R + lift)
				var side := (v1 - v0).cross(v0.normalized()).normalized() * w
				for v in [v0 - side, v0 + side, v1 + side, v0 - side, v1 + side, v1 - side]:
					im.surface_set_color(gcol)
					im.surface_add_vertex(v)
		im.surface_end()


## Dev: --flight=<tail or flight no.> starts following it (for screenshots).
func _follow_flight_dev(q: String) -> void:
	menu.follow_flight(q)
