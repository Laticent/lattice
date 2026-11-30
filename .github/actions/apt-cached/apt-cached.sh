#!/usr/bin/env bash
# System packages from a cached folder of .deb files instead of Ubuntu's package mirror (owner call, 2026-11-11: "cache
# everything we use, a robust mirror list and 3 retries").
#
#   apt-cached.sh download <dir> <pkg>...   fetch <pkg>..., and the packages they need that this machine lacks, into <dir>
#                                           (a cache miss)
#   apt-cached.sh install <dir> <pkg>...    install every .deb in <dir> that this machine lacks or has at a lower version,
#                                           then make sure every <pkg> is installed
#
# The install step writes one line per call to the job's summary (engineering/gotchas/ci.md, the 2026-11-11 mirror outage): how the cache answered, and
# whether the mirror was read. The calling action passes how the cache answered in APT_CACHE (hit = this image's entry,
# fallback = the last image's entry, miss = nothing restored); the line is skipped outside GitHub Actions. A repair that
# shows up night after night is a cache entry that no longer fits, which a log warning alone never surfaced.
#
# Generalized from .github/actions/playwright-webkit/install-deps.sh (#3117's follow-up), which measured why: over 17 CI
# runs an apt step took 36 s at the median, but 5 took over 2 min, 2 over 10, and one never finished inside its job's 25
# minutes (flaky shape F6, engineering/decisions/2026-11-06-flaky-tests.md); on 2026-11-11 a DNS failure on the Azure
# mirror failed every integration shard of a PR twice. A .deb the image already holds at an equal or newer version is
# skipped, so a newer runner image is never downgraded.
#
# A cache built on one runner image can stop fitting a later one: it holds only what that image lacked, and packages pin
# each other's versions. So when dpkg refuses the set, or a listed package is still missing, this repairs from the
# mirror (with a warning), downloading into <dir> so the cache saved under the new image's key fits from then on. Every
# mirror call goes through apt-setup.sh's mirror list and retries, and is itself tried three times.
set -euo pipefail
mode=${1:?download or install}
dir=${2:?the .deb folder}
shift 2
[ "$#" -gt 0 ] || { echo "apt-cached.sh: no packages named" >&2; exit 1; }
pkgs=("$@")
SUDO=; [ "$(id -u)" = 0 ] || SUDO=sudo
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
bash "$here/apt-setup.sh"

# What the IMAGE lacks, not what this job lacks by now. The first call in a job copies dpkg's package list before any
# install, and every download is computed against that copy. Without it, a cache entry depended on what ran earlier in
# the job: a WebKit download after a Chromium install skipped the fonts both browsers need, and every later job that
# restored that entry had to fetch them from the mirror (found by review on #3139).
pristine=${RUNNER_TEMP:-/tmp}/lattice-dpkg-status.pristine
[ -f "$pristine" ] || cp /var/lib/dpkg/status "$pristine"

# A run that fails leaves no folder behind, so a job that tolerates the failure (continue-on-error) cannot save a half
# download as its cache entry.
drop_on_failure() {
  local rc=$?
  [ "$rc" = 0 ] || $SUDO rm -rf "$dir"
  exit "$rc"
}
trap drop_on_failure EXIT

# Three tries, 10 s then 20 s apart, around every call that reads a mirror. apt's own retries cover one download; this
# covers a whole `update` whose index files all failed (apt-get update exits 0 on that, so the install after it is what
# fails, and both are retried together). Each retry first rotates the mirror list (apt-setup.sh N), so a mirror that
# stalls rather than fails is not first in line for all three tries.
with_mirror() {
  local n
  for n in 1 2 3; do
    if "$@"; then return 0; fi
    [ "$n" = 3 ] && break
    echo "::warning::apt attempt $n of 3 failed; retrying in $((n * 10)) s with the mirror list rotated by $n"
    sleep $((n * 10))
    bash "$here/apt-setup.sh" "$n"
  done
  return 1
}

# apt with <dir> as its download folder, so whatever it fetches lands in the cache. The two network phases each run
# under a hard deadline: apt's timeouts bound one fetch, not a call, and on 2026-11-12 an `apt-get update` that kept a
# connection trickling sat 24 minutes in InRelease fetches until the job was cancelled (run 43162229732; three
# integration shards of #3144 did the same). The install itself never runs under a deadline: it reads only the .deb
# files the download put in <dir> (--no-download), so killing it could only leave dpkg half-configured, never save time.
APT_DEADLINE=${APT_DEADLINE:-150}
apt_into() {
  mkdir -p "$dir/partial"
  timeout -k 15 "$APT_DEADLINE" $SUDO apt-get update || { echo "::warning::apt-get update failed or passed ${APT_DEADLINE} s"; return 1; }
  timeout -k 15 "$APT_DEADLINE" $SUDO apt-get "$@" --download-only -o Dir::Cache::archives="$dir" ||
    { echo "::warning::the package download failed or passed ${APT_DEADLINE} s"; return 1; }
  case " $* " in *" --download-only "*) return 0 ;; esac
  $SUDO apt-get "$@" --no-download -o Dir::Cache::archives="$dir"
}
settle() {
  $SUDO rm -rf "$dir/partial" "$dir/lock"
  $SUDO chown -R "$(id -u):$(id -g)" "$dir"
}

# One .deb per package, the newest: after a repair the folder can hold an old and a new version of one package.
prune() {
  local deb name ver best
  declare -A keep=()
  for deb in "$dir"/*.deb; do
    [ -e "$deb" ] || continue
    name=$(dpkg-deb -f "$deb" Package)
    ver=$(dpkg-deb -f "$deb" Version)
    best=${keep[$name]:-}
    if [ -z "$best" ] || dpkg --compare-versions "$ver" gt "$(dpkg-deb -f "$best" Version)"; then keep[$name]=$deb; fi
  done
  for deb in "$dir"/*.deb; do
    [ -e "$deb" ] || continue
    [ "${keep[$(dpkg-deb -f "$deb" Package)]}" = "$deb" ] || rm -f "$deb"
  done
}

# dpkg -i, waiting out another process that holds dpkg's lock instead of reading that as a set that does not fit:
# a lock is not a misfit, and a repair here would make apt-cache-warm.yml's alarm fire on a healthy entry. Three tries,
# 10 s then 20 s apart; a lock still held after that fails the step, because the repair would hit the same lock.
# --auto-deconfigure: dpkg installs the folder's files in name order, so a set that upgrades a pair of packages can meet
# the new half's Breaks against the old half still installed. libasound2-data 1.2.11-1ubuntu0.5 has `Breaks:
# libasound2t64 (<< 1.2.11-1ubuntu0.5)`, sorts before it, and dpkg refused the whole set ("deconfiguration is not
# permitted") though the new libasound2t64 came later in the same call: every fresh entry of the three Playwright sets
# misfit from 2026-11-28 and apt-cache-warm.yml went red. The flag lets dpkg set the old half aside until its upgrade
# in this call lands. A set that lacks the upgrade still leaves that package unconfigured, so dpkg exits non-zero and
# the repair below runs. The flag also lets dpkg remove an image package that a cached one Conflicts with, leaving its
# dependents unconfigured: dpkg still exits non-zero, and the repair's --no-remove then fails the step loudly.
dpkg_install() {
  local n log=${RUNNER_TEMP:-/tmp}/apt-cached-dpkg.log
  for n in 1 2 3; do
    if $SUDO dpkg -i --auto-deconfigure "$@" 2>&1 | tee "$log"; then return 0; fi
    grep -qE '(is|was) locked by another process' "$log" || return 1
    if [ "$n" = 3 ]; then
      echo "::error::dpkg's lock was still held by another process after three tries; not repairing, because the repair needs the same lock."
      exit 1
    fi
    echo "::warning::dpkg's lock is held by another process (try $n of 3); waiting $((n * 10)) s instead of repairing."
    sleep $((n * 10))
  done
}

# One summary line: the folder, how the cache answered, and what the mirror had to supply.
# The line also goes to the job log, so a run shows what the summary got (the summary page is not in the API).
report() {
  local cache=${APT_CACHE:-unknown} mirror=none line
  [ "$cache" != miss ] || mirror='download (cache miss)'
  if [ "$repaired" = 1 ]; then
    local why=()
    [ -z "$dpkg_refused" ] || why+=('the cached set did not fit this image')
    [ "${#missing[@]}" = 0 ] || why+=("${#missing[@]} package(s) not in the cache")
    local joined
    joined=$(IFS=';'; echo "${why[*]}")
    mirror="repair: ${joined//;/; }"
  fi
  # shellcheck disable=SC2016 # the backticks are Markdown, not a command
  line=$(printf -- '- apt-cached `%s`: cache **%s**, mirror read: **%s**' "$(basename "$dir")" "$cache" "$mirror")
  echo "apt-cached.sh: summary: $line"
  # The same answer as step outputs, for a caller that acts on it: apt-cache-warm.yml fails a run whose exact hit still
  # repaired, because an exact hit is never saved again and so repairs on every run until the image moves. Written
  # before the summary, which is skipped outside GitHub Actions.
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf 'cache=%s\nrepaired=%s\n' "$cache" "$([ "$repaired" = 1 ] && echo true || echo false)" >> "$GITHUB_OUTPUT" ||
      echo "::warning::apt-cached.sh could not write its step outputs"
  fi
  if [ -z "${GITHUB_STEP_SUMMARY:-}" ]; then echo "apt-cached.sh: no job summary outside GitHub Actions"; return 0; fi
  # A diagnostics line must never fail an install that worked: under set -e that would also delete the cache folder.
  printf '%s\n' "$line" >> "$GITHUB_STEP_SUMMARY" && echo "apt-cached.sh: wrote the job summary" ||
    echo "::warning::apt-cached.sh could not write the job summary"
}

case "$mode" in
  download)
    with_mirror apt_into install -y --no-install-recommends --download-only -o Dir::State::status="$pristine" "${pkgs[@]}"
    settle
    echo "apt-cached.sh: $(find "$dir" -maxdepth 1 -name '*.deb' | wc -l) packages in $dir"
    ;;
  install)
    mkdir -p "$dir"
    todo=()
    for deb in "$dir"/*.deb; do
      [ -e "$deb" ] || continue
      name=$(dpkg-deb -f "$deb" Package)
      want=$(dpkg-deb -f "$deb" Version)
      have=$(dpkg-query -W -f='${db:Status-Abbrev} ${Version}' "$name" 2>/dev/null || true)
      if [ "${have%% *}" = ii ] && dpkg --compare-versions "${have##* }" ge "$want"; then continue; fi
      todo+=("$deb")
    done
    echo "apt-cached.sh: installing ${#todo[@]} packages from $dir"
    repaired=0
    dpkg_refused=
    if [ "${#todo[@]}" -gt 0 ] && ! dpkg_install "${todo[@]}"; then
      echo "::warning::The cached packages in $dir do not fit this runner image; repairing from Ubuntu's mirror. The cache saved under this image's key will fit."
      # --no-remove: a repair that would take a package off the image fails here, loudly, rather than removing it.
      with_mirror apt_into install -f -y --no-install-recommends --no-remove
      repaired=1
      dpkg_refused=1
    fi
    missing=()
    for name in "${pkgs[@]}"; do
      # The prefix: a package installed for two architectures prints its status twice ("ii ii ").
      case "$(dpkg-query -W -f='${db:Status-Abbrev}' "$name" 2>/dev/null || true)" in ii*) ;; *) missing+=("$name") ;; esac
    done
    if [ "${#missing[@]}" -gt 0 ]; then
      echo "::warning::${#missing[@]} package(s) are not in the cache (${missing[*]}); installing from Ubuntu's mirror."
      with_mirror apt_into install -y --no-install-recommends "${missing[@]}"
      repaired=1
    fi
    settle
    [ "$repaired" = 0 ] || prune
    report
    ;;
  *) echo "apt-cached.sh: unknown mode $mode" >&2; exit 1 ;;
esac
