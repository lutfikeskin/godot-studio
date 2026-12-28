extends Node2D

const GOLD := Color("ffcb66")
const MINT := Color("68fadd")
const PALE := Color("b8c8fa")
var cargo := false
var early := false
var won := false

func label(x, y, words, size, color = Color.WHITE):
	draw_string(ThemeDB.fallback_font, Vector2(x,y), words, HORIZONTAL_ALIGNMENT_LEFT, -1, size, color)

func _draw():
	var ink := Color("141e40")
	var accent := MINT if cargo else GOLD
	draw_rect(Rect2(27,24,26,18), GOLD)
	for x in [27,53]:
		draw_line(Vector2(x,25), Vector2(40,35), ink, 2, true)
	label(64,40,"YÖRÜNGE POSTASI",20)
	label(504,39,"PUAN",14,PALE)
	label(565,41,"100" if won else ("050" if cargo else "000"),22,accent)
	draw_line(Vector2(26,58), Vector2(614,58), Color("38476b"))
	label(495,259,"İSTASYON",14,MINT)
	if not cargo:
		label(288,244,"PAKET",14,GOLD)
	draw_rect(Rect2(24,287,592,53), ink)
	draw_rect(Rect2(24,287,4,53), accent)
	if won:
		label(46,321,"Teslimat tamam!",22,MINT)
		label(434,320,"[ R ]   Yeniden başla",16)
	else:
		label(46,320,"02" if cargo else "01",18,accent)
		var task := "İstasyona götür" if cargo else "Paketi al"
		label(84,320,"Önce paketi al!" if early else task,18,GOLD if early else Color.WHITE)
		label(441,320,"Sol / Sağ ok   Hareket",16,PALE)
