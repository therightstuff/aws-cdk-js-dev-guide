# AWS CDK Javascript Dev Guide

[This project](https://github.com/therightstuff/aws-cdk-js-dev-guide) is a template that's intended to serve as a guide for working with CDK in TypeScript / Javascript.

## Initializing a new project

To initialize a new project using this template, call the [`tools/init.js`](tools/init.js) script from outside of the current directory or run the following command:

```bash
curl https://raw.githubusercontent.com/therightstuff/aws-cdk-js-dev-guide/refs/heads/main/tools/init.js | node
# to run it in force mode
curl https://raw.githubusercontent.com/therightstuff/aws-cdk-js-dev-guide/refs/heads/main/tools/init.js | node - --force
```

This will prompt you for a project name (and whether or not you require a certificate stack for domain management) and then initialize a new CDK project accordingly, copying over the  modifications recommended by this repository.

The initializer installs the template's dependencies and sets the generated project's `cdk.json` app command to `npx tsx bin/<generated-entry>.ts`, preserving its other CDK settings. See [TypeScript 7 and the CDK runner](#typescript-7-and-the-cdk-runner) for why this is required.

The only manual step required to be able to build, synthesize and deploy your new project is to copy the `.env.template` template file to `.env` and insert your AWS account number where specified.

To compare your changes against the latest state of this repository, you can run:

```bash
./tools/diff.js -h
```

### Reinitializing an existing directory

Run `node tools/init.js --force` (or `-f`) from outside the target directory. For the download command above, replace `| node` with `| node - --force`. Without the flag, the initializer stops if the directory exists.

After you accept the risk of overwriting files, choose how to handle the existing contents.

- **Yes** moves the existing contents into a subfolder you name, such as `previous`. Choose a name the generated project does not use.
- **No** copies the generated project over the original. Matching files are replaced, including dotfiles. Unrelated files remain in place.

Both options preserve the original `.git` at the project root. If the original directory had no `.git`, the initializer keeps the generated one.

## Useful commands

- `npm run package-upgrade` upgrade all packages (including layer packages) to their latest versions
- `npm run build`           build layers and compile typescript to js
- `npm run synth`           perform build steps then synthesize the CloudFormation template(s)
                            NOTE FOR WINDOWS USERS: you might need to turn on `Developer Mode`
                            in your settings to enable CDK to use symlinks
- `cdk deploy [STACK_NAME]` deploy the stack (or a named stack if you have multiple stacks) to the configured AWS account/region
- `cdk diff`                compare deployed stack with current state
- `tools/diff.js`          compare your project files against the latest version of this repository

After `cdk deploy` completes, its `Outputs` section includes the API Gateway endpoints and, when `static-website` is enabled, the CloudFront website URL, each configured website domain, their `/api/` proxy base URLs, and the direct site API `/api` endpoint. The naked domain is included only when `isNakedDomainTarget` is enabled. These outputs can also be saved with `cdk deploy --outputs-file outputs.json`.

## History

This was initially an attempt to create a simple way to define, build, test and deploy AWS projects using CDK and SAM. In spite of my discovering that SAM is extremely limited and doesn't integrate well with CDK
[by design](https://github.com/awslabs/aws-sam-cli/issues/1911), it was only after I started trying to integrate lambda layers that it became clear that testing "locally" with SAM means only one thing: deploying everything to the cloud and then invoking lambdas locally against the cloud infrastructure. Once everything's in the cloud already, I can't see much utility in testing locally - it's simpler and safer to deploy a separate stack for testing.

The only real way to test locally would be to recreate the invoked lambda's context manually, which has proved too costly for too little benefit.

## Tooling setup for AWS development

### Preamble

It is valuable and necessary to go through the following steps to familiarize yourself with the tools.

- set up AWS cli tooling
  - install and configure the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/install-cliv2.html)
  - configure your AWS credentials
    - EITHER set up SSO with amazon's identity center (recommended)
    - OR create a programmatic user in IAM with admin permissions
- install node.js (i recommend using [nvm](https://github.com/nvm-sh/nvm) to manage multiple versions)
- if you're using [Visual Studio Code](https://code.visualstudio.com/) (recommended), [configure the AWS toolkit](https://docs.aws.amazon.com/toolkit-for-vscode/latest/userguide/setup-toolkit.html)
- set up credentials with the profile id "default"
- get the 12 digit account id from My Account in console
- follow [the CDK hello world tutorial](https://docs.aws.amazon.com/cdk/latest/guide/getting_started.html#hello_world_tutorial)

### Tool Versions

CDK, like SAM, tends to be updated frequently - sometimes with breaking changes. Prior to committing changes, it's a good idea to ensure that you are using the latest versions and that everything is building and running correctly.

#### TypeScript 7 and the CDK runner

Upgrading from TypeScript 6.0.3 to 7.0.2 breaks CDK startup with `ts-node` 10.9.2: it fails with `Cannot read properties of undefined (reading 'fileExists')` before the application runs. In TypeScript 7.0.2, `require('typescript')` exports version information without the compiler API (`ts.sys`) that `ts-node` expects. This combination is also reported in [ts-node issue #2174](https://github.com/TypeStrong/ts-node/issues/2174).

This template keeps TypeScript 7 and replaces `ts-node` with `tsx`, which uses esbuild to execute TypeScript without that compiler API. Both the dependency and the `cdk.json` app command must change; copying only `package.json` leaves projects trying to launch the old runner. `tools/init.js` applies both changes to new projects.

`tsx` does not type-check. Keep `npm run build` as the compiler check (`tsc`); `npm run synth` already runs the build before synthesis. Run the build before invoking CDK directly, including `cdk deploy`, because direct CDK commands do not run the build script.

#### Upgrading from CDK v1

To upgrade from CDK v1, switch to the [feature/v1-v2-migration branch](https://github.com/therightstuff/aws-cdk-js-dev-guide/tree/feature/v1-v2-migration) which I will leave in place for you to be able to review the changes.

### CDK Initialization

The first step to creating a CDK project is to create a project folder and initialize it with `cdk init app` (eg. `cdk init app --language typescript`) - please note that a CDK project cannot be initialized if the project directory isn't empty. If you would like to use an existing project (like this one) as a template, bear in mind that you will have to rename the stack in multiple locations and it would probably be safer and easier to create a new project and copy and paste in the bits you need (estimated time: 20-30 minutes if you're not familiar with the project structure).

For this reason I've created the [tools/init.js](tools/init.js) script to automate the process, see [Initializing a new project](#initializing-a-new-project) above.

To be able to run the build scripts, execute the following command:

```bash
npm install --save dotenv eslint fs-extra simple-recursive-checksum
```

Copy the following as-is to your new project:

```text
- /aws-cdk-js-dev-guide
|- `/bin`
    |- `/load-sensitive-json.ts`
|- `/lib`
    |- `stacks.json`
    |- `utils.ts`
|- `/tools`
    |- `build-layers.js`
    |- `diff.js`
    |- `package-upgrade.js`
    |- `persistent-shell.js`
    |- `utils.js`
|- `.prettierrc`
|- `.gitignore`
|- `.npmignore`
|- `eslint.config.js`
|- `tsconfig.json`
```

Additionally, you will need to copy the npm script definitions from `package.json`, the `bin/aws-cdk-js-dev-guide.ts` file (with the stack name modified to match your new project), and modify the signature of `lib/aws-cdk-js-dev-guide-stack.ts` to accept custom options.

For manual setup or an existing template-based project, replace the TypeScript runner:

```bash
npm uninstall ts-node
npm install tsx@^4.23.15
```

In `cdk.json`, set `app` to `npx tsx bin/<your-entry-file>.ts` (for example, `npx tsx bin/my-project.ts`). Preserve the other settings and remove any `--prefer-ts-exts` option from the old command. Run `npm run build` and `npm run synth` to check the migration, and commit the updated `package.json`, `package-lock.json`, and `cdk.json` together. See [TypeScript 7 and the CDK runner](#typescript-7-and-the-cdk-runner) for the compatibility rationale.

### CDK Runtime Context

[CDK Runtime context](https://docs.aws.amazon.com/cdk/v2/guide/context.html) is cached to prevent unexpected changes. It is recommended to check in `cdk.context.json` to your repository, but you will find it *.gitignore*d in this one because it can include sensitive information.

**ENSURE THIS FILE IS CHECKED IN TO YOUR PRODUCTION REPOSITORIES!**

### Stack definition

The stack definition is located in the `lib` folder, this is where the stack is configured for deployment. This is just an example, stack configurations can be handled in a wide variety of ways; for TypeScript CDK projects they're used by the entry point in the `bin` folder.

See [AWS CDK API documentation](https://docs.aws.amazon.com/cdk/api/latest/guide/) (in particular, [the constructs library](https://docs.aws.amazon.com/cdk/api/v2/docs/constructs-readme.html)) for reference.

#### Sensitive data (using .env files)

While it's useful to set up stack customizations in the `/lib` folder, it's not a good idea to keep your sensitive secrets in those files as they're at risk of being accidentally checked in. As an alternative, it's recommended to use `dotenv`. `/bin/aws-cdk-js-dev-guide.ts` uses `/bin/load-sensitive-json.ts` to ingest the `/lib/stacks.json` and replace anything surrounded by double braces with the value of the environment variable of the same name.

To get started, you can copy the `.env.template` file in the project root folder to `.env` and insert your AWS account number where specified.

#### Tagging apps and stacks for cost reporting

Tagging can be used for multiple purposes, but it's particularly useful in isolating costs per app / stack.

The example `bin/aws-cdk-js-dev-guide.ts` demonstrates tag configuration for an entire app as well as its individual stacks. Please note that in order to enable tag filtering in the cost explorer,
[tags must be individually activated](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/activating-tags.html).

#### Cloudwatch Logging and Metric Filters

API Gateway access logging must be configured manually. A Lambda function's log group will be automatically generated if not explicitly provided. For both, see the [`simple` lambda sample](#lambda-functions) for reference.

Otherwise, Cloudwatch log event filtering and querying is quite robust, see [the documentation](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/FilterAndPatternSyntax.html).

Custom Cloudwatch metrics can be quite expensive (each dimension on a metric is counted as its own metric for billing purposes), but it is possible to simulate metrics using [Metric Filters](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/MonitoringPolicyExamples.html).

#### API Gateway Log Permissions

For logging, API Gateway has a [single IAM role configured for all API Gateway APIs in a region](https://www.alexdebrie.com/posts/api-gateway-access-logs/#logging-iam-role), which means that removing any of your services in a region would silently disable logging for all the other services.

To circumvent this, it's recommended to always set `DeletionPolicy: Retain` to your API Gateway IAM roles.

#### API Gateway Stages

I have deliberately ignored API Gateway's stage functionality in favour of manually configuring an entire stack as a stage. Without staging specifications the API's default to `prod`, if you want to specify something else then follow this example:

```javascript
const dynamodbApi = new RestApi(this, 'dynamodb-api', {
    deployOptions: {
        stageName: 'prod'
    }
});
```

#### Lambda Functions

Lambda functions are defined in the `handlers` directory, and include a variety of samples.

Lambda         | Handler | Resource Definition |
-------------- | ------- | ------------------- |
`simple`       | [handler](handlers/simple/index.mjs) | [resource definitions](lib/simple-function.ts) |
`layer`        | [node handler](handlers/layer/index.mjs), [python handler](handlers/python/main.py) | [resource definitions](lib/layer-functions.ts) |
`dynamodb`     | [handlers](handlers/dynamodb/) | [resource definitions](lib/dynamodb.ts) |
`postgres rds` | [handler](handlers/postgres/index.mjs) | [resource definitions](lib/rds-database.ts), [security and existing databases](troubleshooting/rds-security.md) |
`scheduled`    | [handler](handlers/scheduled/index.mjs) | [resource definitions](lib/scheduled-function.ts) |
`sqs`          | [handlers](handlers/sqs/) | [resource definitions](lib/sqs.ts) |

Lambda functions MUST return responses in the following format, even if an error has occurred:

```javascript
{
    "isBase64Encoded": false,
    "statusCode": 200,
    "headers": {},
    "body": JSON.stringify({...})
}
```

##### Lambda Architecture

While the default architecture for Lambda functions is x86, it's generally recommended to deploy to ARM architecture where possible.

##### Node.js Lambda Runtime Support

> "When these patches are no longer available, Lambda ends support for the runtime"

[AWS drops support for runtimes as soon as security patches stop being published](https://aws.amazon.com/blogs/compute/managing-aws-lambda-runtime-upgrades/).

At the time of writing, the Node.js 16 runtime is already being phased out, and it's recommended to migrate directly to Node.js 20. Migrating the Lambda functions themselves is pretty straightforward - just rename the `.js` files to `.mjs` and update the function code accordingly. The trickiest part will most likely be migrating from the `aws-sdk` libraries to `@aws-sdk`.

#### Lambda Layers

Layers are composite packages that multiple lambda functions can reference.

To create a layer, simply add a subfolder in the `layers/src` directory that includes one or more of the following files:

- `package.json`
- `package-lock.json`
- `setup.py`
- `requirements.txt`

When the `npm run build` command is run, the packages will be installed into the matching `layers/build` subfolder, and the layer archive will be produced from there.

Notes:

- A `package-lock.json` file will take precedence over `package.json` (ie. `npm ci` will be used instead of `npm install`).
- If none of the above files are available, the folder will be skipped by the build script.
- If your Python functions need binary builds, see [Building Binary Python Dependencies For AMD64 And ARM64 Lambda Layers](https://awstip.com/building-binary-python-dependencies-for-amd64-and-arm64-lambda-layers-efc6f17e4bf6) - simply create a dummy folder under `layers/src` and build directly into the matching `layers/build` subfolder.
- For a more thorough explanation of the build script, see [Fun Challenge: A Script To Handle Lambda Layer Building For Python And Node.js](https://therightstuff.medium.com/fun-challenge-a-script-to-handle-lambda-layer-building-for-python-and-node-js-b02ae27d4db2).

WARNING: A lambda function can use a maximum of 5 layers and be a maximum of 250MB unzipped.

##### Custom Lambda Layer Modules (Node.js)

To include a custom module in a layer, simply add it to a subfolder under the appropriate layer's `src` folder and it will be copied into the layer's build directory. Once the layer has been linked to a lambda function, it can then be accessed by including it from `/opt/nodejs/<module>`.

While there's no problem with storing your layer's custom modules in its root, eg. `layers/src/sample-layer/utils.js`, if the layer is used in conjunction with other layers the modules may be unexpectedly overwritten:

> Your function can access the content of the layer during execution in the
> /opt directory. Layers are applied in the order that's specified, merging any
> folders with the same name. If the same file appears in multiple layers, the
> version in the last applied layer is used.

To prevent this from happening, it's recommended to put custom modules in a subfolder with the same name as the layer eg. `layers/src/sample-layer/sample-layer/utils.js`. Not only does this prevent overwriting, but referencing the modules from your lambda functions becomes clearer as `require('/opt/nodejs/utils')` becomes `require('/opt/nodejs/sample-layer/utils')`.

#### API Gateway Integrations

When you create a `RestApi` object, the `.root` resource defaults to `/prod/`. You can add HTTP method handlers to the root, or add resource objects and add method handlers to those. To add a resource parameter, simply add a resource enclosed in curly braces (`{}`) and this will be accessible in the `event`
object as `event.pathParameters`.

Querystring parameters will be available in the `event` object as `event.queryStringParameters`.

NOTE: it is not possible to rename a path parameter, as CDK will attempt to deploy the new resource before removing the old one and it cannot deploy two resources with the same path structure. The workaround suggested on [the serverless issue thread](https://github.com/serverless/serverless/issues/3785) is to comment out the resource definition, deploy, then uncomment it and deploy again.

##### CORS

CORS support can be configured on a single resource, or on a resource and all of its children.

In order for CORS to be allowed it must be enabled on a RestApi resource AND the appropriate headers must be returned by the lambda function it calls.

```javascript
// Enable CORS for all resources of an api
const api = new RestApi(this, 'api-name', {
    defaultCorsPreflightOptions: {
        // array containing an origin, or Cors.ALL_ORIGINS
        allowOrigins: [ corsOrigin ],
        // array of methods eg. [ 'OPTIONS', 'GET', 'POST', 'PUT', 'DELETE' ]
        allowMethods: Cors.ALL_METHODS,
    }
});

// OR

// Enable CORS for a specific api resource
const api2 = new RestApi(this, 'api2-name');
api2Objects = api2.root.addResource('objects');
api2Objects.addCorsPreflight({
    // array containing an origin, or Cors.ALL_ORIGINS
    allowOrigins: [ corsOrigin ],
    // array of methods eg. [ 'OPTIONS', 'GET', 'POST', 'PUT', 'DELETE' ]
    allowMethods: Cors.ALL_METHODS,
});
```

`handlers/myhandler/index.js`:

```javascript
resolve({
    "isBase64Encoded": false,
    "statusCode": 200,
    "headers": {
        'Access-Control-Allow-Origin': process.env.CORS_ORIGIN,
        'Access-Control-Allow-Credentials': true,
    },
    "body": JSON.stringify({ "success": true })
});
```

NOTE: This project defines an origin per stack in the `lib/stacks.json` file, which requires a modification to the `AwsStack` signature. This is not a CDK requirement, you should configure it in any way that suits your purposes.

For more details see [the API Gateway library documentation](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apigateway-readme.html), and [the CORS documentation](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apigateway.Cors.html) in particular.

#### Domains and Static Websites

New static website buckets use CloudFormation-generated names; the public domain is configured on CloudFront and DNS independently. When adapting this example to an already deployed website, preserve its existing bucket name unless you have planned a bucket replacement and data migration.

##### Hosted Zone Management

While I'm sure it's possible to create the required hosted zone using CDK, I'm not sure one would want to considering the need to point one's domain name to the AWS nameservers. Configuring the hosted zone is relatively straightforward using the AWS console:

1. Open the AWS Console on the Route 53 service.
2. Select Hosted Zones and then Create Hosted Zone.
3. Enter your domain name (the naked domain eg. example.com) and select Public Hosted Zone.
4. Once created, select the hosted zone's NS record and copy the nameserver values to your domain configuration with your domain name registrar.

WARNING: If the domain is not configured correctly using the hosted zone's nameservers prior to deployment, the certificate will not be validated and there's a good chance the stack will require manual intervention to rollback the changes or delete it.

See [https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/CreatingHostedZone.html](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/CreatingHostedZone.html) for more details.

##### Certificate Stack Configuration

Certificates can only be hosted in the `us-east-1` region (N. Virginia), and the `DnsValidatedCertificate` construct I originally used has been deprecated in favor of the `Certificate` construct, which does not support specifying the certificate's region.

To set up a certificate for a stack that's hosted in a different region, you need to create a separate certificate stack and inject its hosted zone and certificate objects into your primary stacks.

##### Deploying a Certificate Stack

There is no need to explicitly deploy certificate stacks, as they will be direct dependencies of their respective primary stacks and will be deployed automatically along with them.

##### Multiple Projects Per Domain

Separate CDK projects in separate repositories are able to use a shared domain / hosted zone as long as there are no DNS record conflicts. For example, one project can create an A record for the naked domain (eg. [https://example.com](https://example.com)) and the second project can create a CNAME record for a subdomain (eg. [https://abc.example.com](https://abc.example.com)).

Each project must create its own certificates, and secondary projects (ie. projects that do not manage the A records) must always use the fully qualified domain name (FQDN) instead of the domain name.

### Deployment

By default, CDK deploys stacks that are [environment-agnostic](https://docs.aws.amazon.com/cdk/latest/guide/environments.html).
To enable environment-agnostic deployments, run `cdk bootstrap` before `cdk deploy`, but configuring specific regions is the safer practice.

**NOTE**: While environment-agnostic deployments are usually possible, there are certain constructs that are simply incompatible. See the `WrappedError` from the Hosted Zone lookup for an example of this.

To deploy to specific regions, update the `bin/stacks.json` file with the desired region and account numbers. Remember, the `stacks.json` file is simply a suggestion and you can manage your configurations any way you like.

To deploy a stack, `cdk deploy <stack name>` (wildcards are supported).

If you don't want to review each set of changes, use the `--require-approval=never` option (not recommended).

The `Outputs` displayed at the end of the process include the API Gateway endpoints. These can be used as-is for the example lambda functions.

### Redeploying a Stack

One of the great advantages of using CDK is that updating a stack is as simple as running the `cdk deploy <stack name>` again.

### Debugging

Testing a lambda function via the API Gateway interface is unlikely to report useful error details. If a function is not behaving correctly or is failing, go to your CloudWatch dashboard and find the log group for the function.

### Deleting a Stack

If for whatever reason you decide you want to delete a stack in its entirety, install the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/install-cliv2.html) and run `aws cloudformation delete-stack --stack-name <stack name> --region <region name>`.
