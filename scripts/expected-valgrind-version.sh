#!/usr/bin/env sh

set -e

if [ -n "${GUNGRAUN_ACTION_DEBUG}" ]; then set -x; fi

scripts_dir="$(dirname "${0}")"

strategy="$1"
valgrind_version="$2"

latest_source_version() {
    version="$("${scripts_dir}/source-valgrind-versions.sh" | tail -1)"
    if [ -z "$version" ]; then
        echo "Could not determine latest Valgrind source version" >&2
        exit 1
    fi
    echo "$version"
}

case "$strategy" in
system)
    system_version="$("${scripts_dir}/system-valgrind-version.sh")"

    if [ -z "$valgrind_version" ] || [ "$valgrind_version" = "auto" ]; then
        echo "${system_version}"
    elif [ "$valgrind_version" = "latest" ]; then
        latest_version="$(latest_source_version)"
        if [ "$system_version" = "$latest_version" ]; then
            echo "${latest_version}"
        else
            echo "none"
        fi
    elif [ "$system_version" = "$valgrind_version" ]; then
        echo "${valgrind_version}"
    else
        echo "none"
    fi
    ;;
builder)
    builder_target=""
    if [ "$(uname -s)" = "Darwin" ]; then
        arch="$(uname -m)"
        if [ "$arch" = "arm64" ]; then arch="aarch64"; fi
        builder_target="${arch}-macos-$(sw_vers -productVersion | cut -d. -f1)"
    fi

    if [ "$valgrind_version" = "latest" ] || [ "$valgrind_version" = "auto" ]; then
        latest_builder_version="$("${scripts_dir}/builder-valgrind-versions.sh" "$builder_target" | tail -1)"
        if [ -z "$latest_builder_version" ]; then
            echo "none"
        else
            echo "${latest_builder_version}"
        fi
    elif "${scripts_dir}/builder-valgrind-versions.sh" "$builder_target" | grep -qx "$valgrind_version"; then
        echo "${valgrind_version}"
    else
        echo "none"
    fi
    ;;
source)
    if [ "$valgrind_version" = "latest" ] || [ "$valgrind_version" = "auto" ]; then
        latest_source_version="$(latest_source_version)"
        echo "${latest_source_version}"
    elif "${scripts_dir}/source-valgrind-versions.sh" | grep -q "$valgrind_version"; then
        echo "${valgrind_version}"
    else
        echo "none"
    fi
    ;;
*)
    echo "Invalid value for valgrind-strategy: ${strategy}" >&2
    exit 1
    ;;
esac
