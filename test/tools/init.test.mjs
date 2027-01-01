import { describe, it, expect, jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';

const initSource = fs.readFileSync(new URL('../../tools/init.js', import.meta.url), 'utf8');

describe('template initialization', () => {
    it('starts from a standalone downloaded file in an empty directory', () => {
        const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-init-standalone-'));
        try {
            const script = path.join(sandbox, 'init.js');
            fs.writeFileSync(script, initSource);
            const result = spawnSync(process.execPath, [script], {
                cwd: sandbox,
                input: '\n',
                encoding: 'utf8',
                detached: true,
                timeout: 5000,
            });
            expect(result.error).toBeUndefined();
            expect(result.status).toBe(1);
            expect(result.stdout).toContain('Enter project name:');
            expect(result.stderr).toContain('Project name is required.');
        } finally {
            fs.rmSync(sandbox, { recursive: true, force: true });
        }
    });

    it.each([
        ['plain-project', 'n', 'plain-project.ts', true],
        ['certificate-project', 'yes', 'certificate-entry.ts', false],
    ])('configures tsx for %s and preserves CDK settings', async (projectName, certAnswer, binFile, isTTY) => {
        await runInit({ projectName, certAnswer, binFile, isTTY });
    });

    async function runInit({ projectName = 'example', certAnswer = 'n', binFile = 'example.ts',
        isTTY = true, flags = [], answers = [], existing = false, hasGit = true, failure, expectedError, verify }) {
        const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-init-test-'));
        let cwd = sandbox;
        const project = path.join(sandbox, projectName);
        if (existing) {
            fs.mkdirSync(project);
            if (hasGit) {
                fs.mkdirSync(path.join(project, '.git'));
                fs.writeFileSync(path.join(project, '.git/HEAD'), 'original');
            }
            fs.writeFileSync(path.join(project, 'README.md'), 'old');
            fs.mkdirSync(path.join(project, 'lib'));
            fs.writeFileSync(path.join(project, 'lib/custom.ts'), 'keep');
        }
        const scopedFs = { ...fs, ...Object.fromEntries([
            'existsSync', 'mkdirSync', 'rmSync', 'writeFileSync', 'readFileSync',
            'chmodSync', 'readdirSync',
        ].map(method => [method, (file, ...args) => fs[method](path.resolve(cwd, file), ...args)])) };
        if (failure === 'copy') {
            scopedFs.cpSync = (source, target, options) => {
                fs.cpSync(source, target, options);
                if (source.endsWith('README.md')) throw new Error('Copy failed');
            };
        }
        const originalCdk = {
            app: `npx ts-node --prefer-ts-exts bin/${binFile}`,
            context: { 'test:featureFlag': true },
            watch: { include: ['**'], exclude: ['README.md'] },
        };
        const templatePackage = {
            scripts: { build: 'tsc', synth: 'npm run build && cdk synth' },
            dependencies: { tsx: '^4.23.15', typescript: '~7.0.2' },
        };
        const templates = {
            'README.md': '# Template\n',
            'package.json': JSON.stringify(templatePackage),
            'tsconfig.json': JSON.stringify({ exclude: ['node_modules', 'static-website'] }),
            'eslint.config.js': "module.exports = [{ ignores: ['static-website/**'] }];",
            'bin/aws-cdk-js-dev-guide.ts': "import { AwsStack } from '../lib/aws-cdk-js-dev-guide-stack';\n",
        };
        const execSync = jest.fn(command => {
            if (command === 'npx cdk init app --language typescript') {
                for (const dir of ['bin', 'lib', 'test', '.git']) scopedFs.mkdirSync(dir);
                scopedFs.writeFileSync('.git/generated', '');
                scopedFs.writeFileSync('package.json', JSON.stringify({
                    name: projectName,
                    devDependencies: { 'ts-node': '^10.9.2' },
                }));
                scopedFs.writeFileSync('cdk.json', JSON.stringify(originalCdk));
                scopedFs.writeFileSync(`bin/${binFile}`, "import { TestStack } from '../lib/test-stack';\n");
                scopedFs.writeFileSync('lib/test-stack.ts', '');
            } else {
                expect(command).toBe('npm install');
                if (failure === 'install') throw new Error('Install failed');
                // Check the launch command is fixed before installing the new dependencies.
                expect(JSON.parse(scopedFs.readFileSync('cdk.json', 'utf8'))).toEqual({
                    ...originalCdk,
                    app: `npx tsx bin/${binFile}`,
                });
            }
        });

        const stdin = { isTTY };
        const terminal = { destroy: jest.fn() };
        scopedFs.openSync = jest.fn(() => 42);
        scopedFs.createReadStream = jest.fn(() => terminal);
        const close = jest.fn();
        const modules = {
            'node:fs': scopedFs,
            'node:path': path,
            'node:child_process': { execSync },
            'node:readline': {
                createInterface({ input }) {
                    expect(input).toBe(isTTY ? stdin : terminal);
                    return {
                        async *[Symbol.asyncIterator]() { yield* [projectName, certAnswer, ...answers]; },
                        close,
                    };
                },
            },
            'node:https': {
                get(url, callback) {
                    const relativePath = new URL(url).pathname.split('/main/')[1];
                    const response = new EventEmitter();
                    response.statusCode = 200;
                    callback(response);
                    queueMicrotask(() => {
                        response.emit('data', templates[relativePath] ?? '');
                        response.emit('end');
                    });
                    return new EventEmitter();
                },
            },
        };
        const exit = jest.fn();
        const errors = [];

        try {
            await vm.runInNewContext(initSource, {
                require(name) {
                    if (!(name in modules)) throw new Error(`Unexpected module: ${name}`);
                    return modules[name];
                },
                process: { argv: ['node', 'init.js', ...flags], stdout: { write() {} }, cwd: () => cwd, chdir: dir => { cwd = dir; }, exit, stdin, platform: 'darwin' },
                console: { log() {}, error: error => errors.push(error) },
            });
            expect(cwd).toBe(sandbox);
            expect(fs.readdirSync(sandbox)).toEqual([projectName]);
            if (existing && hasGit) {
                expect(fs.readFileSync(path.join(project, '.git/HEAD'), 'utf8')).toBe('original');
                expect(fs.existsSync(path.join(project, '.git/generated'))).toBe(false);
            }
            verify?.(project);
            if (expectedError) {
                expect(exit.mock.calls).toEqual([[1]]);
                expect(errors.map(error => error.message)).toEqual([expect.stringContaining(expectedError)]);
                expect(fs.readFileSync(path.join(project, 'README.md'), 'utf8')).toBe('old');
                expect(fs.readdirSync(project).sort()).toEqual(['.git', 'README.md', 'lib']);
                return;
            }
            expect(errors).toEqual([]);
            expect(exit.mock.calls).toEqual([[0]]);
            expect(close).toHaveBeenCalledTimes(1);
            if (!isTTY) {
                expect(scopedFs.openSync).toHaveBeenCalledWith('/dev/tty', 'r');
                expect(terminal.destroy).toHaveBeenCalledTimes(1);
            }
            expect(execSync).toHaveBeenCalledWith('npm install', expect.any(Object));
            const generatedPackage = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
            expect(generatedPackage.dependencies).toEqual(templatePackage.dependencies);
            expect(generatedPackage.devDependencies?.['ts-node']).toBeUndefined();
            expect(generatedPackage.scripts).toEqual(templatePackage.scripts);
        } finally {
            fs.rmSync(sandbox, { recursive: true, force: true });
        }
    }

    it.each([['y', 'archive'], ['n', '']])('keeps generated Git metadata without an original repository (%s)', async (answer, name) => {
        await runInit({
            existing: true, hasGit: false, flags: ['-f'], answers: ['yes', answer, name],
            verify(project) {
                expect(fs.existsSync(path.join(project, '.git/generated'))).toBe(true);
                expect(fs.existsSync(path.join(project, name, 'lib/custom.ts'))).toBe(true);
            },
        });
    });

    it('moves the original into a subfolder and restores Git at the root', async () => {
        await runInit({ existing: true, flags: ['-f'], answers: ['yes', 'y', 'archive'], verify(project) {
            expect(fs.readFileSync(path.join(project, 'archive/README.md'), 'utf8')).toBe('old');
            expect(fs.existsSync(path.join(project, 'archive/.git'))).toBe(false);
            expect(fs.existsSync(path.join(project, 'lib/custom.ts'))).toBe(false);
            expect(fs.readFileSync(path.join(project, 'archive/lib/custom.ts'), 'utf8')).toBe('keep');
        } });
    });

    it('overwrites matching files and preserves unrelated nested files', async () => {
        await runInit({ existing: true, flags: ['--force'], answers: ['y', 'no'], verify(project) {
            expect(fs.readFileSync(path.join(project, 'README.md'), 'utf8')).toBe('# example\n');
            expect(fs.readFileSync(path.join(project, 'lib/custom.ts'), 'utf8')).toBe('keep');
            expect(fs.existsSync(path.join(project, '.gitignore'))).toBe(true);
        } });
    });

    it.each([
        [[], [], 'already exists'],
        [['-f'], [], 'Input closed'],
        [['-f'], [''], 'cancelled'],
        [['-f'], ['yes', 'y', '../outside'], 'single subfolder'],
        [['-f'], ['yes', 'y', 'lib'], 'already contains'],
        [['-f'], ['yes', 'n'], 'Install failed', 'install'],
        [['-f'], ['yes', 'n'], 'Copy failed', 'copy'],
    ])('preserves the original for %j %j (%s)', async (flags, answers, expectedError, failure = undefined) => {
        await runInit({ existing: true, flags, answers, expectedError, failure });
    });
});
