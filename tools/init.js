#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const https = require('node:https');

const readline = require('node:readline');

const repoBaseUrl = 'https://raw.githubusercontent.com/therightstuff/aws-cdk-js-dev-guide/main/';

// Keep prompts self-contained: curl | node downloads only this file.
function createPrompts() {
    let input = process.stdin;
    if (!input.isTTY && process.platform !== 'win32') {
        try {
            input = fs.createReadStream(null, { fd: fs.openSync('/dev/tty', 'r') });
        } catch {
            // Allow redirected answers when no controlling terminal is available.
        }
    }

    const rl = readline.createInterface({ input, output: process.stdout });
    const lines = rl[Symbol.asyncIterator]();
    return {
        async ask(query) {
            process.stdout.write(query);
            const { value, done } = await lines.next();
            if (done) throw new Error('Input closed. Initialization cancelled.');
            return value;
        },
        close() {
            rl.close();
            if (input !== process.stdin) input.destroy();
        },
    };
}

const prompts = createPrompts();

function fetchFile(relativePath) {
    return new Promise((resolve, reject) => {
        const url = `${repoBaseUrl}${relativePath}`;
        https.get(url, (res) => {
            if (res.statusCode !== 200) {
                reject(new Error(`Failed to fetch ${relativePath}: ${res.statusCode}`));
                return;
            }
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => resolve(data));
        }).on('error', reject);
    });
}

const isYes = answer => ['y', 'yes'].includes(answer.trim().toLowerCase());
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

async function chooseBackup(projectDir) {
    if (!stat(projectDir).isDirectory()) throw new Error('Expected a directory, not a file or symlink.');
    const relative = path.relative(fs.realpathSync(projectDir), fs.realpathSync(process.cwd()));
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
        throw new Error('Run init from outside the target directory.');
    }

    const accepted = await prompts.ask(`WARNING: Initializing ${projectDir} may permanently overwrite files. Accept this risk? (y/N): `);
    if (!isYes(accepted)) throw new Error('Initialization cancelled.');

    const answer = await prompts.ask('Move existing contents to a subfolder? [Y/n] (n = overwrite matching files): ');
    if (['n', 'no'].includes(answer.trim().toLowerCase())) return null;
    if (answer.trim() && !isYes(answer)) throw new Error('Expected yes or no.');

    const name = (await prompts.ask('Subfolder name: ')).trim();
    if (!name || ['.', '..', '.git'].includes(name.toLowerCase()) || /[/\\:\0]/.test(name)) {
        throw new Error('Enter a single subfolder name other than .git, . or ..');
    }
    return name;
}

// Keep replaced entries until every copy succeeds. Never follow an existing symlink.
function overlay(source, target, replaced, undo) {
    const existing = stat(target);
    if (existing?.isDirectory() && stat(source).isDirectory()) {
        for (const entry of fs.readdirSync(source)) {
            overlay(path.join(source, entry), path.join(target, entry), replaced, undo);
        }
        return;
    }
    if (existing) {
        const saved = path.join(replaced, String(undo.length));
        fs.renameSync(target, saved);
        undo.push(() => fs.renameSync(saved, target));
    }
    undo.push(() => fs.rmSync(target, { recursive: true, force: true }));
    fs.cpSync(source, target, { recursive: true, verbatimSymlinks: true });
}

async function reinitialize(projectDir, backupName, initialize) {
    const temp = fs.mkdtempSync(path.join(path.dirname(projectDir), '.cdk-init-'));
    const original = path.join(temp, 'original');
    const generated = path.join(temp, 'generated');
    const undo = [];
    function move(from, to) {
        fs.renameSync(from, to);
        undo.push(() => fs.renameSync(to, from));
    }

    console.log(`Temporary project storage: ${temp}`);
    try {
        move(projectDir, original);
        fs.mkdirSync(projectDir);
        undo.push(() => fs.rmSync(projectDir, { recursive: true, force: true }));
        await initialize();

        if (backupName) {
            const backup = path.join(projectDir, backupName);
            if (stat(backup)) throw new Error(`Generated project already contains ${backupName}.`);
            move(original, backup);
            const git = path.join(projectDir, '.git');
            const oldGit = path.join(backup, '.git');
            if (stat(oldGit)) {
                fs.rmSync(git, { recursive: true, force: true });
                move(oldGit, git);
            }
        } else {
            move(projectDir, generated);
            fs.renameSync(original, projectDir);
            // The original is back in place. Only undo the overlay from here on.
            undo.length = 0;
            for (const entry of fs.readdirSync(generated)) {
                if (entry === '.git' && stat(path.join(projectDir, entry))) continue;
                overlay(path.join(generated, entry), path.join(projectDir, entry), temp, undo);
            }
        }
    } catch (error) {
        try {
            for (const restore of undo.reverse()) restore();
        } catch (restoreError) {
            throw new AggregateError([error, restoreError], `Recovery incomplete. Check ${temp} and ${projectDir}.`, { cause: restoreError });
        }
        fs.rmSync(temp, { recursive: true, force: true });
        throw error;
    }
    fs.rmSync(temp, { recursive: true, force: true });
}

async function main() {
    const projectName = await prompts.ask('Enter project name: ');
    if (!projectName.trim()) throw new Error('Project name is required.');

    const useCertStack = isYes(await prompts.ask('Use certificate stack? (y/N): '));
    const cwd = process.cwd();
    const projectDir = path.resolve(cwd, projectName);
    const initialize = async () => {
        console.log(`Initializing project ${projectName}...`);
        process.chdir(projectDir);
        try {
            await initializeProject(projectName, useCertStack);
        } finally {
            process.chdir(cwd);
        }
    };

    const existing = stat(projectDir);
    let backupName;
    if (existing) {
        if (!process.argv.slice(2).some(arg => arg === '-f' || arg === '--force')) {
            throw new Error(`Directory ${projectName} already exists. Use -f or --force to reinitialize it.`);
        }
        backupName = await chooseBackup(projectDir);
    }
    prompts.close();

    if (existing) {
        await reinitialize(projectDir, backupName, initialize);
    } else {
        fs.mkdirSync(projectDir);
        await initialize();
    }
    console.log('Done! Project initialized.');
}

async function initializeProject(projectName, useCertStack) {
    console.log('Running cdk init...');
    execSync('npx cdk init app --language typescript', { stdio: ['ignore', 'inherit', 'inherit'] });

    console.log('Removing test folder...');
    fs.rmSync('test', { recursive: true, force: true });

    console.log('Copying tools...');
    fs.mkdirSync('tools', { recursive: true });
    const tools = [
        'build-layers.js',
        'diff.js',
        'package-upgrade.js',
        'persistent-shell.js',
        'utils.js',
    ];
    for (const tool of tools) {
        const content = await fetchFile(`tools/${tool}`);
        fs.writeFileSync(`tools/${tool}`, content);
        fs.chmodSync(`tools/${tool}`, 0o755);
    }

    console.log('Copying README...');
    try {
        let readmeContent = await fetchFile('README.md');
        // Replace the first heading with the project name
        readmeContent = readmeContent.replace(/^#\s+.+$/m, `# ${projectName}`);
        fs.writeFileSync('README.md', readmeContent);
    } catch {
        throw new Error('Could not fetch README.md, aborting.');
    }

    console.log('Copying configurations...');
    const configs = [
        '.env.template',
        '.gitignore',
        '.prettierrc',
        'eslint.config.js',
        'tsconfig.json'
    ];
    for (const config of configs) {
        try {
            const content = await fetchFile(config);
            fs.writeFileSync(config, content);
        } catch {
            throw new Error(`Could not fetch ${config}, aborting.`);
        }
    }

    console.log('Updating package.json...');
    const remotePackageJsonStr = await fetchFile('package.json');
    const remotePackageJson = JSON.parse(remotePackageJsonStr);
    const localPackageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

    // overwrite scripts
    localPackageJson.scripts = remotePackageJson.scripts;

    // overwrite dependencies
    localPackageJson.dependencies = remotePackageJson.dependencies;

    // overwrite devDependencies
    localPackageJson.devDependencies = remotePackageJson.devDependencies;

    fs.writeFileSync('package.json', JSON.stringify(localPackageJson, null, 2));

    if (!useCertStack) {
        console.log('Updating configurations (removing static-website)...');

        if (fs.existsSync('tsconfig.json')) {
            const tsConfig = JSON.parse(fs.readFileSync('tsconfig.json', 'utf8'));
            if (tsConfig.exclude) {
                tsConfig.exclude = tsConfig.exclude.filter(e => e !== 'static-website');
                fs.writeFileSync('tsconfig.json', JSON.stringify(tsConfig, null, 2));
            }
        }

        if (fs.existsSync('eslint.config.js')) {
            let eslintConfig = fs.readFileSync('eslint.config.js', 'utf8');
            eslintConfig = eslintConfig.replaceAll(/'static-website\/\*\*',?\s*/g, '');
            fs.writeFileSync('eslint.config.js', eslintConfig);
        }
    }

    console.log('Setting up lib folder...');
    const stacksJson = {
        "dev-us": {
            "description": "sample dev stack in us-east-1",
            "region": "us-east-1",
            "account": "{{AWS_ACCOUNT_NO}}",
            ...(useCertStack ? {
                "corsOrigin": "*",
                "domainName": "example.com",
                "subdomainNames": ["www"],
                "isNakedDomainTarget": true
            } : {})
        }
    };
    fs.writeFileSync('lib/stacks.json', JSON.stringify(stacksJson, null, 4));

    const stackFile = fs.readdirSync('lib').find(f => f.endsWith('-stack.ts'));
    if (stackFile) {
        let stackContent = fs.readFileSync(`lib/${stackFile}`, 'utf8');
        // Modify constructor to accept options
        stackContent = stackContent.replace(
            /constructor\s*\(([^)]*)\)\s*{/,
            'constructor($1, customOptions?: any) {'
        );
        // Inject customOptions initialization
        stackContent = stackContent.replace(
            /super\s*\(\s*scope,\s*id\s*(,[^)]*)?\);/,
            'super(scope, id$1);\n    customOptions = customOptions ?? {};'
        );
        fs.writeFileSync(`lib/${stackFile}`, stackContent);
    }

    let stackClassName = 'AwsStack';
    let stackImportPath = '../lib/aws-cdk-js-dev-guide-stack';
    const binFile = fs.readdirSync('bin').find(f => f.endsWith('.ts') && !f.includes('load-sensitive-json'));

    if (binFile) {
        const originalBinContent = fs.readFileSync(`bin/${binFile}`, 'utf8');
        const stackImportMatch = originalBinContent.match(/import\s+\{\s*(\w+)\s*\}\s+from\s+'(\.\.\/lib\/[^']+)';/);
        if (stackImportMatch) {
            stackClassName = stackImportMatch[1];
            stackImportPath = stackImportMatch[2];
        }
    } else {
        throw new Error('No valid bin file found.');
    }

    console.log('Updating CDK app command...');
    const cdkConfig = JSON.parse(fs.readFileSync('cdk.json', 'utf8'));
    // Keep the generated CDK settings, but replace ts-node for TypeScript 7 compatibility.
    cdkConfig.app = `npx tsx bin/${binFile}`;
    fs.writeFileSync('cdk.json', JSON.stringify(cdkConfig, null, 2) + '\n');

    if (useCertStack) {
        const certStackContent = await fetchFile('lib/certificate-stack.ts');
        fs.writeFileSync('lib/certificate-stack.ts', certStackContent);

        console.log('Setting up static website...');
        fs.mkdirSync('static-website/js', { recursive: true });
        fs.mkdirSync('static-website/subdirectory', { recursive: true });

        const staticWebsiteLibFile = 'lib/static-website.ts';

        const staticWebsiteFiles = [
            staticWebsiteLibFile,
            'static-website/error-403.html',
            'static-website/error-404.html',
            'static-website/index.html',
            'static-website/js/sample.js',
            'static-website/subdirectory/index.html'
        ];

        for (const file of staticWebsiteFiles) {
            let content = await fetchFile(file);
            if (file === staticWebsiteLibFile) {
                 const libImportPath = stackImportPath.replace('../lib/', './');
                 content = content.replace(
                    /import\s+\{\s*AwsStack\s*\}\s+from\s+"[^"]+";/,
                    `import { ${stackClassName} } from "${libImportPath}";`
                );
                content = content.replaceAll('AwsStack', stackClassName);
            }
            fs.writeFileSync(file, content);
        }
    }

    const wrappedErrorContent = await fetchFile('lib/utils.ts');
    fs.writeFileSync('lib/utils.ts', wrappedErrorContent);

    console.log('Setting up bin folder...');
    const loadSensitiveJsonContent = await fetchFile('bin/load-sensitive-json.ts');
    fs.writeFileSync('bin/load-sensitive-json.ts', loadSensitiveJsonContent);

    let newBinContent = await fetchFile('bin/aws-cdk-js-dev-guide.ts');

    // Replace stack import
    newBinContent = newBinContent.replace(
        /import\s+\{\s*AwsStack\s*\}\s+from\s+'\.\.\/lib\/aws-cdk-js-dev-guide-stack';/,
        `import { ${stackClassName} } from '${stackImportPath}';`
    );

    // Replace stack class usage
    newBinContent = newBinContent.replaceAll(/new\s+AwsStack\s*\(/g, `new ${stackClassName}(`);

    // Replace stack name prefix
    newBinContent = newBinContent.replaceAll('`AwsStack-', `\`${stackClassName}-`);

    if (useCertStack) {
        // replace if (stack.domainName && stack.resources.includes("static-website")) { with only a check for the domain name
        newBinContent = newBinContent.replace(
            /if\s*\(stack\.domainName\s.*/,
            'if (stack.domainName) {'
        );
    } else {
        // Remove CertificateStack import
        newBinContent = newBinContent.replace(/import\s+\{\s*CertificateStack\s*\}\s+from\s+'\.\.\/lib\/certificate-stack';\n/, '');

        // Remove CertificateStack logic block, identified by the comments // CERTIFICATE-STACK-START and // CERTIFICATE-STACK-END
        newBinContent = newBinContent.replace(
            /\s*\/\/ CERTIFICATE-STACK-START[\s\S]*?\/\/ CERTIFICATE-STACK-END\s*/,
            '\n\n    '
        );

        // Remove the crossRegionReferences flag setting
        newBinContent = newBinContent.replace(
            /\s*\/\/ if the stack requires a certificate[\s\S]*?crossRegionReferences = true;\s*}/,
            '\n\n    '
        );
    }

    fs.writeFileSync(`bin/${binFile}`, newBinContent);

    console.log('Setting up layers...');
    fs.mkdirSync('layers/build', { recursive: true });
    fs.mkdirSync('layers/src/sample-layer/sample-layer', { recursive: true });

    const layerFiles = [
        'layers/src/sample-layer/package.json',
        'layers/src/sample-layer/requirements.txt',
        'layers/src/sample-layer/sample-layer/utils.mjs'
    ];

    for (const file of layerFiles) {
        const content = await fetchFile(file);
        const dest = file; // Structure matches
        fs.writeFileSync(dest, content);
    }

    console.log('Setting up handlers...');
    fs.mkdirSync('handlers/simple', { recursive: true });
    const handlerContent = await fetchFile('handlers/simple/index.mjs');
    fs.writeFileSync('handlers/simple/index.mjs', handlerContent);

    console.log('Running npm install...');
    // Ignore stdin so npm doesn't try to read from the curl pipe
    execSync('npm install', { stdio: ['ignore', 'inherit', 'inherit'] });
}

main().then(() => process.exit(0), err => {
    console.error(err);
    process.exit(1);
});
