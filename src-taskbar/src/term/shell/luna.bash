[ -n "$__luna_ready" ] && return 0 2>/dev/null
__luna_escape() {
    local s="${1//\\/\\\\}"
    s="${s//;/\\x3b}"
    s="${s//$'\n'/\\x0a}"
    builtin printf '%s' "$s"
}

__luna_ready=0
__luna_ran=0
__luna_status=0

__luna_preexec() {
    [ "$__luna_ready" = 1 ] || return
    [ -n "$COMP_LINE" ] && return
    __luna_ready=0
    __luna_ran=1
    local line
    line=$(HISTTIMEFORMAT= builtin history 1)
    line="${line#*[0-9]  }"
    builtin printf '\e]633;E;%s\a\e]633;C\a' "$(__luna_escape "${line:-$BASH_COMMAND}")"
}

__luna_save_status() {
    __luna_status=$?
}

__luna_precmd() {
    if [ "$__luna_ran" = 1 ]; then
        builtin printf '\e]633;D;%s\a' "$__luna_status"
    else
        builtin printf '\e]633;D\a'
    fi
    __luna_ran=0
    local dir="$PWD"
    case "$OSTYPE" in msys* | cygwin*) dir=$(builtin pwd -W) ;; esac
    [ -n "$WSL_DISTRO_NAME" ] && dir=$(wslpath -w "$PWD" 2>/dev/null || builtin printf '%s' "$PWD")
    builtin printf '\e]633;P;Cwd=%s\a' "$(__luna_escape "$dir")"
    if [[ "$PS1" != *'633;A'* ]]; then
        PS1='\[\e]633;A\a\]'"$PS1"'\[\e]633;B\a\]'
    fi
    __luna_ready=1
}

unset LUNA_SHELL
export -n PROMPT_COMMAND
PROMPT_COMMAND="__luna_save_status
__luna_precmd"
__luna_precmd
trap '__luna_preexec' DEBUG
