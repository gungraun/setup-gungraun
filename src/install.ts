import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as fs from 'fs';
import * as io from '@actions/io';
import * as path from 'path';
import * as os from 'os';
import { detectArch, detectPlatform, detectTarget } from './detect.js';
import {
    downloadAndExtractRunner,
    downloadAndExtractValgrind,
    downloadAndExtractValgrindSource,
    downloadAndExtractValgrindUrl
} from './download.js';
import {
    resolveValgrindBuilderAssetName,
    resolveValgrindVersion,
    resolveRunnerVersion
} from './resolve.js';
import {
    execPrivileged,
    findBinary,
    getCargoBin,
    logInstalledVersion,
    printError,
    printInfo,
    printWarning,
    withGroup
} from './utils.js';
import { Version } from './version.js';
import { RunnerStrategy, ValgrindStrategy } from './inputs.js';
import { PackagesInstaller, FetchLatestPackageVersion } from './platform.js';
import { quote } from 'shell-quote';

export function getRunnerInstallDir(): { dir: string; needsExport: boolean } | null {
    if (process.env.CARGO_INSTALL_ROOT) {
        return { dir: `${process.env.CARGO_INSTALL_ROOT}/bin`, needsExport: false };
    }
    if (process.env.CARGO_HOME) {
        return { dir: `${process.env.CARGO_HOME}/bin`, needsExport: false };
    }
    if (process.env.HOME) {
        return { dir: `${process.env.HOME}/.cargo/bin`, needsExport: true };
    }
    if (process.env.RUNNER_TEMP) {
        return { dir: `${process.env.RUNNER_TEMP}/.cargo/bin`, needsExport: true };
    }

    return null;
}

export async function installDebugSymbols(): Promise<void> {
    let warning = false;
    try {
        const { packageManager } = await detectPlatform();
        if (packageManager) {
            await packageManager.accept(
                new PackagesInstaller(...packageManager.getDebugInfoPackages())
            );
        } else {
            warning = true;
        }
    } catch {
        warning = true;
    }

    if (warning) {
        printWarning(`Failed to install debug symbols for libc. That means you might not \
be able to use the memcheck tool. Other tools will likely still work`);
    }
}

/** Installs the gungraun-runner by trying each strategy in order until one succeeds. */
export async function installRunner(
    version: Version,
    strategies: RunnerStrategy[],
    githubToken: string,
    target: string
): Promise<void> {
    for (let index = 0; index < strategies.length; index++) {
        const strategy = strategies[index];
        switch (strategy) {
            case 'binstall': {
                const result = await installRunnerWithBinstall(version, target, githubToken);
                if (result) {
                    await logInstalledVersion('gungraun-runner', 'gungraun-runner');
                    return;
                }
                break;
            }
            case 'release': {
                const result = await installRunnerFromRelease(version, githubToken, target);
                if (result) {
                    await logInstalledVersion('gungraun-runner', 'gungraun-runner');
                    return;
                }
                break;
            }
            case 'source': {
                const result = await installRunnerFromSource(version);
                if (result) {
                    await logInstalledVersion('gungraun-runner', 'gungraun-runner');
                    return;
                }
                break;
            }
            case 'none': {
                printInfo('Skipping gungraun-runner installation');
                return;
            }
            default: {
                throw new Error(`Invalid strategy '${strategy}'`);
            }
        }

        if (index === strategies.length - 1) {
            printError(`Last runner strategy '${strategy}' failed`);
        } else {
            printInfo(`Runner strategy '${strategy}' was tried`);
        }
    }

    throw new Error('All runner install strategies failed');
}

/** Installs gungraun-runner from a GitHub release archive. */
export async function installRunnerFromRelease(
    version: Version,
    githubToken: string,
    target: string
): Promise<boolean> {
    return withGroup(`Downloading gungraun-runner '${version}'`, async () => {
        try {
            const resolvedVersion = await resolveRunnerVersion(version, githubToken);
            const extractDir = await downloadAndExtractRunner(resolvedVersion, target, githubToken);

            const runnerPath = await findBinary(extractDir, 'gungraun-runner');
            if (!runnerPath) {
                printInfo('Could not find gungraun-runner binary in archive');
                return false;
            }

            const result = getRunnerInstallDir();
            if (!result) {
                printInfo('Unable to find a installation directory for gungraun-runner');
                return false;
            }
            const { dir: installDir, needsExport } = result;

            await exec.exec('chmod', ['+x', runnerPath]);

            if (!fs.existsSync(installDir)) {
                fs.mkdirSync(installDir, { recursive: true });
            }

            await io.mv(runnerPath, path.join(installDir, 'gungraun-runner'));

            if (needsExport) {
                core.addPath(installDir);

                process.env.PATH = `${installDir}${path.delimiter}${process.env.PATH}`;

                core.exportVariable('GUNGRAUN_RUNNER', path.join(installDir, 'gungraun-runner'));
            }

            return true;
        } catch (error) {
            printInfo(
                `Failed to install gungraun-runner from release: ${(error as Error).message}`
            );

            return false;
        }
    });
}

/** Installs gungraun-runner from source via cargo install. */
export async function installRunnerFromSource(version: Version, target?: string): Promise<boolean> {
    return withGroup('Installing gungraun-runner via cargo install', async () => {
        try {
            const args = ['install', 'gungraun-runner'];
            if (!version.isLatest()) {
                args.push('--version', version.toString());
            }
            if (target) {
                args.push('--target', target);
            }

            await exec.exec(getCargoBin(), args);

            return true;
        } catch (error) {
            printInfo(`Failed to install gungraun-runner from source: ${(error as Error).message}`);

            return false;
        }
    });
}

/** Installs gungraun-runner via cargo-binstall if available. */
export async function installRunnerWithBinstall(
    version: Version,
    target?: string,
    githubToken = ''
): Promise<boolean> {
    if (!(await io.which('cargo-binstall', false))) {
        return false;
    }

    return withGroup('Installing gungraun-runner via cargo-binstall', async () => {
        try {
            const args = ['binstall', '-y', '--disable-strategies', 'compile'];
            if (target) {
                args.push(`--targets`, target);
            }
            if (version.isLatest()) {
                args.push('gungraun-runner');
            } else {
                args.push(`gungraun-runner@${version}`);
            }

            if (githubToken) {
                await exec.exec(getCargoBin(), args, {
                    env: {
                        ...(process.env as Record<string, string>),
                        GITHUB_TOKEN: githubToken
                    }
                });
            } else {
                await exec.exec(getCargoBin(), args);
            }

            return true;
        } catch (error) {
            printInfo(
                `Failed to install gungraun-runner with cargo-binstall: ${(error as Error).message}`
            );

            return false;
        }
    });
}

/** Installs valgrind by trying each strategy in order until one succeeds. */
export async function installValgrind(
    version: Version,
    strategies: ValgrindStrategy[],
    installBuildDeps: boolean = false,
    githubToken: string,
    valgrindUrl?: URL,
    valgrindShaUrl?: URL,
    configureArgs: string[] = [],
    makeEnvs: Map<string, string> = new Map()
): Promise<void> {
    for (let index = 0; index < strategies.length; index++) {
        const strategy = strategies[index];
        switch (strategy) {
            case 'builder': {
                const result = await installValgrindFromBuilder(
                    version.isAuto() ? Version.latest() : version,
                    githubToken,
                    valgrindUrl,
                    valgrindShaUrl
                );
                if (result) {
                    await logInstalledVersion('valgrind', 'valgrind');
                    return;
                }
                break;
            }
            case 'system': {
                if (process.platform === 'darwin') {
                    printInfo(`Valgrind strategy '${strategy}' is not supported on macOS`);
                    break;
                }
                const result = await installValgrindWithPackageManager(version);
                if (result) {
                    await logInstalledVersion('valgrind', 'valgrind');
                    return;
                }
                break;
            }
            case 'source': {
                if (process.platform === 'darwin') {
                    printInfo(`Valgrind strategy '${strategy}' is not supported on macOS`);
                    break;
                }
                const result = await installValgrindFromSource(
                    version.isAuto() ? Version.latest() : version,
                    installBuildDeps,
                    configureArgs,
                    makeEnvs
                );
                if (result) {
                    await logInstalledVersion('valgrind', 'valgrind');
                    return;
                }
                break;
            }
            case 'none': {
                printInfo('Skipping valgrind installation');
                return;
            }
            default: {
                throw new Error(`Invalid strategy '${strategy}'`);
            }
        }

        if (index === strategies.length - 1) {
            printError(`Last Valgrind strategy '${strategy}' failed`);
        } else {
            printInfo(`Valgrind strategy '${strategy}' was tried`);
        }
    }

    throw new Error('All valgrind installation strategies failed');
}

/** Installs valgrind from the gungraun/valgrind-builder GitHub release. */
export async function installValgrindFromBuilder(
    version: Version,
    githubToken: string,
    valgrindUrl?: URL,
    valgrindShaUrl?: URL
): Promise<boolean> {
    return withGroup('Installing valgrind from builder', async () => {
        try {
            let extractDir: string;
            if (valgrindUrl) {
                printInfo(`Downloading Valgrind archive from url '${valgrindUrl}'`);

                const { extractDir: dir } = await downloadAndExtractValgrindUrl(
                    valgrindUrl,
                    valgrindShaUrl
                );

                extractDir = dir;
            } else {
                const { platform } = await detectPlatform();
                const target = await detectTarget();
                const arch = detectArch(target);

                const { asset, available } = await resolveValgrindBuilderAssetName(
                    version,
                    arch,
                    platform,
                    githubToken
                );
                if (!asset) {
                    const versions = available.length > 0 ? available.join(', ') : 'none';
                    printInfo(
                        `No Valgrind builder release found for Valgrind version ${version} \
(${arch}-${platform}). Available for ${arch}-${platform}: ${versions}`
                    );
                    return false;
                }

                const { name } = asset;
                const sha = asset.sha ? `, fork commit ${asset.sha}` : '';

                printInfo(
                    `Downloading Valgrind builder archive '${name}' (Valgrind ${asset.version}${sha})`
                );
                // This is not the valgrind version. We always use the latest version of the builder
                // release and extract the archive attached to the latest release with the given
                // `name`.
                extractDir = await downloadAndExtractValgrind(Version.latest(), name, githubToken);
            }

            if (process.platform === 'darwin') {
                await execPrivileged('mkdir', ['-p', '/usr/local']);
                await execPrivileged('cp', [
                    '-a',
                    path.join(extractDir, 'usr', 'local') + '/.',
                    '/usr/local'
                ]);
            } else {
                const entries = await fs.promises.readdir(extractDir);
                await execPrivileged('cp', [
                    '-a',
                    ...entries.map((e) => path.join(extractDir, e)),
                    '/'
                ]);
            }
        } catch (error) {
            printInfo(`Failed to install Valgrind from release: ${(error as Error).message}`);

            return false;
        }

        if (process.platform !== 'darwin') {
            await installDebugSymbols();
        }
        return true;
    });
}

/** Installs valgrind using the system package manager. */
export async function installValgrindWithPackageManager(version: Version): Promise<boolean> {
    return withGroup('Installing valgrind via package manager', async () => {
        const { packageManager } = await detectPlatform();

        if (!packageManager) {
            printInfo(`Cannot install Valgrind: No package manager detected for this platform`);

            return false;
        }

        if (!version.isAuto()) {
            try {
                const latestVersion = await resolveValgrindVersion(version);
                const packageVersion = await packageManager.accept(
                    new FetchLatestPackageVersion('valgrind')
                );

                if (!packageVersion) {
                    printInfo(`Unable to retrieve version information with ${packageManager}.`);
                    return false;
                } else if (!latestVersion.equals(packageVersion)) {
                    printInfo(`The package version doesn't match the requested version`);
                    return false;
                } else {
                    // pass through to install with package manager
                }
            } catch (error) {
                printInfo(
                    `Error retrieving package version with ${packageManager}: ${(error as Error).message}`
                );
                return false;
            }
        }

        try {
            await packageManager.accept(
                new PackagesInstaller('valgrind', ...packageManager.getDebugInfoPackages())
            );

            return true;
        } catch (error) {
            printInfo(
                `Failed to install Valgrind with package manager: ${(error as Error).message}`
            );

            return false;
        }
    });
}

/** Installs build dependencies required to compile valgrind from source. */
export async function installValgrindBuildDeps(): Promise<boolean> {
    const { packageManager } = await detectPlatform();

    if (!packageManager) {
        printInfo(`Cannot install build dependencies: unsupported package manager`);
        return false;
    }

    try {
        const packages = packageManager.getValgrindBuildDeps();
        await packageManager.accept(new PackagesInstaller(...packages));
        printInfo(`Installed build dependencies: ${packages.join(', ')}`);

        return true;
    } catch (error) {
        printInfo(`Failed to install build dependencies: ${(error as Error).message}`);

        return false;
    }
}

/** Installs valgrind from the source tarball. */
export async function installValgrindFromSource(
    version: Version,
    installBuildDeps: boolean = false,
    configureArgs: string[] = [],
    makeEnvs: Map<string, string> = new Map()
): Promise<boolean> {
    return withGroup('Installing valgrind from source', async () => {
        try {
            const { id } = await detectPlatform();
            const resolvedVersion = await resolveValgrindVersion(version);

            if (installBuildDeps) {
                const depsResult = await installValgrindBuildDeps();
                if (!depsResult) {
                    printInfo('Failed to install build dependencies');
                    return false;
                }
            }

            const extractDir = await downloadAndExtractValgrindSource(resolvedVersion);
            const sourceDir = path.join(extractDir, `valgrind-${resolvedVersion}`);

            const execOpts: exec.ExecOptions = { cwd: sourceDir };
            const args = ['--prefix=/usr'];

            // based on the APKBUILD:
            // https://gitlab.alpinelinux.org/alpine/aports/-/blob/68861fc5eb9fcc485c720fdf743272b41cbc313b/main/valgrind/APKBUILD
            if (id === 'alpine') {
                execOpts.env = {
                    CFLAGS: '-fno-stack-protector -no-pie -U_FORTIFY_SOURCE',
                    ...(process.env as Record<string, string>),
                    ...Object.fromEntries(makeEnvs)
                };
                args.push('--without-mpicc');
            } else {
                execOpts.env = {
                    ...(process.env as Record<string, string>),
                    ...Object.fromEntries(makeEnvs)
                };
            }
            args.push(...configureArgs);

            printInfo(`:: Running: ./configure ${quote(args)}`);
            await exec.exec('./configure', args, execOpts);

            const ncpus = os.cpus().length;
            const makeArgs = [`-j${ncpus}`, 'BUILD_DOCS=none'];

            printInfo(`:: Running: make ${quote(args)}`);
            await exec.exec('make', makeArgs, { ...execOpts });

            printInfo(`:: Running: make install`);
            await execPrivileged('make', ['install'], { cwd: sourceDir });
        } catch (error) {
            printInfo(`Failed to install Valgrind from source: ${(error as Error).message}`);
            return false;
        }

        await installDebugSymbols();
        return true;
    });
}
