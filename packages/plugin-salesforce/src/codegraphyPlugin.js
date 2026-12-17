// CodeGraphy Core plugin:  exports the Salesforce dependency graph to SQLite, parses it into
// per-file findings and reports them to Core through the plugin API.
const fs = require( 'fs' );
const path = require( 'path' );
const Module = require( 'module' );

const PLUGIN_ID = 'codegraphy.salesforce';
const OUTPUT_RELATIVE_PATH = '.codegraphy/salesforcedependency.sqlite';
const EXTERNAL_NODE_TYPE = `plugin:${PLUGIN_ID}:external-class`;
const SOBJECT_NODE_TYPE = `plugin:${PLUGIN_ID}:sobject`;
const NODE_TYPE_BY_KIND = new Map( [ [ 'class', EXTERNAL_NODE_TYPE ], [ 'sobject', SOBJECT_NODE_TYPE ] ] );

// the graph code was written for the VS Code extension host:  give it a headless `vscode`
// whose settings come from plugin options and whose messages are dropped
function installHeadlessVscode( getSettings ) {
    const shim = {
        workspace: {
            getConfiguration: () => ( {
                get: ( key, defaultValue ) => {
                    const settings = getSettings();
                    return key in settings ? settings[ key ] : defaultValue;
                }
            } )
        },
        window: {
            showInformationMessage: () => undefined,
            showErrorMessage: () => undefined,
            showWarningMessage: () => undefined
        }
    };
    const originalLoad = Module._load;
    Module._load = function( request, parent, ...rest ) {
        if( request === 'vscode' && parent && parent.filename && parent.filename.startsWith( __dirname ) ) {
            return shim;
        }
        return originalLoad.call( this, request, parent, ...rest );
    };
}

const rowsOf = ( db, sql ) => {
    const result = db.exec( sql )[ 0 ];
    return result ? result.values : [];
};

// reads the exported database into findings per relative file path:
//   { symbols: node[], nodes: node[] (file-less endpoints), relations: [{ from, to, type }] }
// Every edge is kept:  one whose far end has no file (external class, sObject) is carried by node id.
async function readFindings( databaseFile ) {
    const SQL = await require( 'sql.js' )();
    const db = new SQL.Database( fs.readFileSync( databaseFile ) );
    try {
        const filePaths = new Map( rowsOf( db, 'SELECT id, path FROM File' ) );
        const nodes = new Map();
        rowsOf( db, `SELECT n.id, n.key, n.parentId, n.fileId, s.name, s.kind, s.language
                    FROM Node n JOIN Symbol s ON s.nodeId = n.id` )
            .forEach( ( [ id, key, parentId, fileId, name, kind, language ] ) =>
                nodes.set( id, { id, key, parentId, fileId, name, kind, language } ) );

        // methods have no file of their own:  they live in the file of their owner
        const filePathOf = node => {
            for( let current = node, depth = 0; current && depth < 10; depth++ ) {
                if( current.fileId !== null ) {
                    return filePaths.get( current.fileId ) || null;
                }
                current = nodes.get( current.parentId );
            }
            return null;
        };
        nodes.forEach( node => { node.relativePath = filePathOf( node ); } );

        const findings = new Map();
        const forFile = relativePath => {
            if( ! findings.has( relativePath ) ) {
                findings.set( relativePath, { symbols: [], nodes: new Map(), relations: [] } );
            }
            return findings.get( relativePath );
        };
        nodes.forEach( node => {
            if( node.relativePath ) {
                forFile( node.relativePath ).symbols.push( node );
            }
        } );
        rowsOf( db, 'SELECT sourceNodeId, targetNodeId, type FROM Edge' ).forEach( ( [ from, to, type ] ) => {
            const source = nodes.get( from );
            const target = nodes.get( to );
            // file nodes are not symbols:  the file->symbol `contains` edges are Core's own
            if( ! source || ! target ) {
                return;
            }
            // the edge is reported by the file of whichever end has one (the source's, if both do)
            const owner = source.relativePath || target.relativePath;
            if( ! owner ) {
                return;
            }
            const entry = forFile( owner );
            [ source, target ].filter( end => ! end.relativePath ).forEach( end => entry.nodes.set( end.key, end ) );
            entry.relations.push( { source, target, type } );
        } );
        return findings;
    } finally {
        db.close();
    }
}

function createSalesforcePlugin( factoryOptions ) {
    const options = ( factoryOptions && factoryOptions.options ) || {};
    let findings = new Map();
    let installed = false;

    const runExport = async workspaceRoot => {
        const outputFile = path.join( workspaceRoot, OUTPUT_RELATIVE_PATH );
        fs.mkdirSync( path.dirname( outputFile ), { recursive: true } );
        if( ! installed ) {
            installHeadlessVscode( () => ( {
                showMethods: true, showExternalClasses: true, ...options
                , exportSqlite: true, sqliteFile: outputFile
            } ) );
            installed = true;
        }
        fs.rmSync( outputFile, { force: true } );
        try {
            await require( './dependencyGraph.js' ).createGraph( workspaceRoot, null, [ '--all', '--sqlite-only', '--quiet-sqlite' ] );
            findings = fs.existsSync( outputFile ) ? await readFindings( outputFile ) : new Map();
        } catch( error ) {
            findings = new Map();
            console.error( `[${PLUGIN_ID}] Salesforce export failed: ${error.message}` );
        }
    };

    return {
        id: PLUGIN_ID,
        name: 'Salesforce',
        version: require( '../package.json' ).version,
        apiVersion: '^4.0.0',
        supportedExtensions: [ '.cls', '.trigger', '.js', '.html', '.cmp', '.page', '.component', '.xml' ],
        defaultFilters: [ '**/.sfdx/**', '**/.sf/**' ],
        updateImpact: { toggle: 'reanalyze-plugin-files', defaultSetting: 'reanalyze-plugin-files' },

        contributeNodeTypes: () => [
            { id: EXTERNAL_NODE_TYPE, label: 'Apex External Class', defaultVisible: true, parentId: 'symbol' },
            { id: SOBJECT_NODE_TYPE, label: 'sObject', defaultVisible: true, parentId: 'symbol' }
        ],

        contributeEdgeTypes: () => [],

        contributeGraphScopeCapabilities: () => ( {
            nodeTypes: [ 'symbol:class', 'symbol:method', EXTERNAL_NODE_TYPE, SOBJECT_NODE_TYPE ],
            edgeTypes: [ 'import', 'call', 'inherit', 'implements', 'reference', 'contains' ]
        } ),

        async initialize( workspaceRoot ) {
            await runExport( workspaceRoot );
        },

        // probing the workspace refreshes the export so findings follow file changes
        async onPreAnalyze( files, workspaceRoot ) {
            await runExport( workspaceRoot );
        },

        async onFilesChanged( files, workspaceRoot ) {
            await runExport( workspaceRoot );
            return [ ...findings.keys() ];
        },

        async analyzeFile( filePath, content, workspaceRoot, context ) {
            const relativePath = path.relative( workspaceRoot, filePath ).replace( /\\/g, '/' );
            const found = findings.get( relativePath );
            if( ! found ) {
                return { filePath, relations: [] };
            }
            const includeSymbols = ! context || ! context.features || context.features.symbols !== false;
            const absolute = relative => path.join( workspaceRoot, relative );
            const endpoint = ( node, side ) => node.relativePath
                ? {
                    [ `${side}FilePath` ]: absolute( node.relativePath )
                    , ...( includeSymbols ? { [ `${side}SymbolId` ]: node.key } : {} )
                }
                : { [ `${side}NodeId` ]: node.key };

            return {
                filePath,
                ...( includeSymbols ? {
                    symbols: found.symbols.map( node => ( {
                        id: node.key, name: node.name, kind: node.kind, filePath
                        , metadata: { language: node.language || '', source: PLUGIN_ID }
                    } ) )
                } : {} ),
                nodes: [ ...found.nodes.values() ].map( node => ( {
                    id: node.key
                    , nodeType: NODE_TYPE_BY_KIND.get( node.kind ) || SOBJECT_NODE_TYPE
                    , label: node.name
                    , metadata: { language: node.language || '', source: PLUGIN_ID }
                } ) ),
                relations: found.relations.map( ( { source, target, type } ) => {
                    const from = endpoint( source, 'from' );
                    const to = endpoint( target, 'to' );
                    return {
                        kind: type
                        , pluginId: PLUGIN_ID
                        , sourceId: `salesforce-${type}`
                        // a file-less source still needs the file that reports it
                        , fromFilePath: filePath
                        , ...from
                        , ...to
                        , ...( to.toFilePath ? { resolvedPath: to.toFilePath } : {} )
                    };
                } )
            };
        },

        onUnload() {
            findings = new Map();
        }
    };
}

module.exports = createSalesforcePlugin;
module.exports.default = createSalesforcePlugin;
