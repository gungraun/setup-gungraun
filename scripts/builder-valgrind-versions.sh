#!/usr/bin/env sh

set -e

if [ -n "${GUNGRAUN_ACTION_DEBUG}" ]; then set -x; fi

target="$1"

gh release view --repo gungraun/valgrind-builder --json assets --jq '.assets[].name' |
    awk -v target="$target" '
        /^valgrind-/ && /\.tar\.gz$/ && (target == "" || index($0, "-" target ".tar.gz") > 0) {
            if (match($0, /^valgrind-[0-9]+\.[0-9]+\.[0-9]+[-_]/)) {
                print substr($0, 10, RLENGTH - 10)
            }
        }' |
    sort -uV
