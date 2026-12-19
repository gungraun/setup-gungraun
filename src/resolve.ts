import * as exec from '@actions/exec';
import { getOctokit } from '@actions/github';
import {
    GUNGRAUN_REPO,
    isDebug,
    randNumber,
    retry,
    VALGRIND_BUILDER_REPO,
    VALGRIND_SOURCE_REPO
} from './utils.js';
import { ResolvedVersion, Version } from './version.js';

interface ReleaseAsset {
    name: string;
    browserDownloadUrl: string;
}

interface ReleaseInfo {
    tagName: string;
    assets: ReleaseAsset[];
}

/** Fetches release assets for a given repo and tag from the GitHub API. */
export async function fetchReleaseAssetData(
    repo: string,
    version: Version,
    githubToken: string,
    retries?: number
): Promise<ReleaseInfo> {
    const octokit = getOctokit(githubToken);
    const [owner, repoName] = repo.split('/');
    try {
        return await retry(retries ?? 5, async () => {
            let release: {
                data: {
                    tag_name: string;
                    assets: { name: string; browser_download_url: string }[];
                };
            };
            if (version.isLatest()) {
                release = await octokit.rest.repos.getLatestRelease({
                    owner,
                    repo: repoName
                });
            } else {
                release = await octokit.rest.repos.getReleaseByTag({
                    owner,
                    repo: repoName,
                    tag: version.withPrefix()
                });
            }

            return {
                tagName: release.data.tag_name,
                assets: release.data.assets.map((a) => ({
                    name: a.name,
                    browserDownloadUrl: a.browser_download_url
                }))
            };
        });
    } catch (error) {
        throw new Error(`Failed to fetch release assets: ${(error as Error).message}`, {
            cause: error
        });
    }
}

export async function fetchRunnerVersions(
    githubToken: string,
    retries?: number
): Promise<ResolvedVersion[]> {
    const octokit = getOctokit(githubToken);
    const [owner, repoName] = GUNGRAUN_REPO.split('/');
    try {
        return await retry(retries ?? 5, async () => {
            const { data } = await octokit.rest.repos.listReleases({
                owner,
                repo: repoName
            });
            if (data.length > 0) {
                return data.map((d: { tag_name: string }) =>
                    ResolvedVersion.fromString(d.tag_name)
                );
            } else {
                throw new Error(`At least one version should be present`);
            }
        });
    } catch (error) {
        throw new Error(`Failed to fetch gungraun-runner versions: ${(error as Error).message}`, {
            cause: error
        });
    }
}

export async function fetchSortedValgrindVersions(): Promise<ResolvedVersion[]> {
    const stdout = await retry(
        5,
        async () => {
            const output = await exec.getExecOutput(
                'git',
                ['ls-remote', '--tags', VALGRIND_SOURCE_REPO],
                {
                    silent: !isDebug(),
                    ignoreReturnCode: true
                }
            );
            if (typeof output.exitCode === 'number' && output.exitCode !== 0) {
                const detail = output.stderr.trim() || `git exited with code ${output.exitCode}`;
                throw new Error(`Failed to fetch valgrind tags from sourceware.org: ${detail}`);
            }
            return output.stdout;
        },
        (retryIndex) => randNumber(5000, Math.min(10_000 * 2 ** retryIndex, 120_000) + 1)
    );

    const versions = stdout
        .trim()
        .split('\n')
        .filter((l) => !l.includes('^{}'))
        .map((l) => ResolvedVersion.fromValgrindTag(l))
        .sort((a, b) => a.compare(b));

    if (versions.length === 0) {
        throw new Error('Could not determine latest valgrind version from sourceware.org');
    }

    return versions;
}

async function resolveLatestTag(
    repo: string,
    notFoundMessage: string,
    githubToken: string,
    retries?: number
): Promise<ResolvedVersion> {
    const octokit = getOctokit(githubToken);
    const [owner, repoName] = repo.split('/');
    let tag: string;
    try {
        tag = await retry(retries ?? 5, async () => {
            const { data } = await octokit.rest.repos.getLatestRelease({
                owner,
                repo: repoName
            });
            return data.tag_name;
        });
    } catch (error) {
        throw new Error(notFoundMessage + `: ${(error as Error).message}`, { cause: error });
    }

    return ResolvedVersion.fromString(tag);
}

/** Resolves a gungraun-runner version tag, fetching "latest" from GitHub if needed. */
export async function resolveRunnerVersion(
    version: Version,
    githubToken: string,
    retries?: number
): Promise<ResolvedVersion> {
    if (!version.isAutoOrLatest()) {
        return version;
    }

    return await resolveLatestTag(
        GUNGRAUN_REPO,
        'Could not determine latest release version for gungraun-runner',
        githubToken,
        retries
    );
}

export interface BuilderAsset {
    version: ResolvedVersion;
    name: string;
    sha?: string;
}

export interface BuilderAssetResolution {
    asset: BuilderAsset | null;
    available: ResolvedVersion[];
}

/** Resolves the valgrind asset name matching the given architecture and platform. */
export async function resolveValgrindBuilderAssetName(
    version: Version,
    arch: string,
    platform: string,
    githubToken: string
): Promise<BuilderAssetResolution> {
    // This is not the version of valgrind but the version of valgrind-builder and we always want
    // the assets from the latest valgrind-builder release.
    const release = await fetchReleaseAssetData(
        VALGRIND_BUILDER_REPO,
        Version.latest(),
        githubToken
    );

    // Examples: valgrind-3.19.0-x86_64-ubuntu-22.04.tar.gz,
    // valgrind-3.28.1_3d5d572e-aarch64-macos-26.tar.gz
    const pattern = new RegExp(
        String.raw`^valgrind-(\d+)\.(\d+)\.(\d+)(?:_([0-9a-f]{8}))?-${RegExp.escape(arch)}-${RegExp.escape(platform)}\.tar\.gz$`
    );

    const sorted: BuilderAsset[] = release.assets
        .map((a) => a.name.match(pattern))
        .filter((match) => match != null)
        .map((m) => ({
            version: new ResolvedVersion(Number(m[1]), Number(m[2]), Number(m[3])),
            name: m[0],
            sha: m[4]
        }))
        .sort((a, b) => a.version.compare(b.version) || a.name.localeCompare(b.name));

    const available = sorted
        .map((a) => a.version)
        .filter((v, i, all) => i === 0 || !v.equals(all[i - 1]));

    const candidates = version.isAutoOrLatest()
        ? sorted
        : sorted.filter((a) => version.equals(a.version));

    return { asset: candidates[candidates.length - 1] ?? null, available };
}

/** Resolves a valgrind version for building from source, using git ls-remote for "latest" and
 * "auto". */
export async function resolveValgrindVersion(version: Version): Promise<ResolvedVersion> {
    if (!version.isAutoOrLatest()) {
        return ResolvedVersion.fromVersion(version);
    }

    const versions = await fetchSortedValgrindVersions();
    return versions[versions.length - 1];
}
