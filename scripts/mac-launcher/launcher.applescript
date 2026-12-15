-- Serves the web version of NetSketch inside this app on localhost and opens it in the default browser.
-- The port stays the same, the browser keeps the settings of the app under it.
property port : "47707"
property server : ""

on run
	openWindow()
end run

-- A click on the icon in the Dock while the app runs.
on reopen
	openWindow()
end reopen

on quit
	if server is not "" then do shell script "kill " & server & " 2>/dev/null || true"
	set server to ""
	continue quit
end quit

on openWindow()
	set address to "http://127.0.0.1:" & port & "/"
	set isUp to "curl -s -m 1 " & address & " | grep -q '<title>NetSketch</title>'"
	try
		do shell script isUp
	on error
		set web to quoted form of (POSIX path of (path to me) & "Contents/Resources/web")
		set server to do shell script "/usr/bin/python3 -m http.server " & port & " --bind 127.0.0.1 --directory " & web & " >/dev/null 2>&1 & echo $!"
		try
			do shell script "for i in $(seq 1 50); do " & isUp & " && exit 0; sleep 0.1; done; exit 1"
		on error
			display alert "NetSketch se nepodařilo spustit" message "Port " & port & " na tomto Macu nejspíš používá jiný program, nebo chybí /usr/bin/python3 (nainstaluje ho příkaz xcode-select --install)."
			quit
			return
		end try
	end try
	do shell script "open " & address
end openWindow
