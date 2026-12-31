on run argv
    set sourceID to item 1 of argv
    set viewerCommand to item 2 of argv
    set token to item 3 of argv
    if application id "com.googlecode.iterm2" is not running then return ""
    tell application id "com.googlecode.iterm2"
        repeat with w in windows
            repeat with t in tabs of w
                if sourceID is in (unique ID of sessions of t) then
                    set src to first session of t whose unique ID is sourceID
                    repeat with pane in sessions of t
                        if (variable pane named "user.mermaidSource") is sourceID then
                            set target to variable pane named "user.mermaidTarget"
                            if target is missing value or target is "" then return "pending"
                            return target
                        end if
                    end repeat
                    if viewerCommand is "" then return ""
                    set previousPane to current session of t
                    set newPane to split vertically with default profile src command viewerCommand
                    set variable newPane named "user.mermaidTarget" to token
                    set variable newPane named "user.mermaidSource" to sourceID
                    select previousPane
                    return token
                end if
            end repeat
        end repeat
    end tell
    return ""
end run
