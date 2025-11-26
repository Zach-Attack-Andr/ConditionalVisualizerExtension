import * as vscode from 'vscode';
import { LogicParser, LogicStep } from './logicParser';

export function activate(context: vscode.ExtensionContext) {
    console.log('Conditional Visualizer is now active!');

    let currentPanel: vscode.WebviewPanel | undefined = undefined;

    // Command to start visualization
    let startDisposable = vscode.commands.registerCommand('conditionalVisualizer.start', () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showErrorMessage('No active editor found');
            return;
        }

        const steps = LogicParser.parse(editor.document);
        
        if (currentPanel) {
            currentPanel.reveal(vscode.ViewColumn.Two);
        } else {
            currentPanel = vscode.window.createWebviewPanel(
                'conditionalVisualizer',
                'Conditional Logic Visualizer',
                vscode.ViewColumn.Two,
                {
                    enableScripts: true
                }
            );
            
            currentPanel.onDidDispose(
                () => {
                    currentPanel = undefined;
                },
                null,
                context.subscriptions
            );
        }

        currentPanel.webview.html = getWebviewContent(steps);

        // Handle messages from the webview
        currentPanel.webview.onDidReceiveMessage(
            message => {
                switch (message.command) {
                    case 'highlightLine':
                        highlightLine(editor, message.lineNumber);
                        return;
                }
            },
            undefined,
            context.subscriptions
        );
    });

    // Command to trace line
    let traceDisposable = vscode.commands.registerCommand('conditionalVisualizer.traceLine', () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            return;
        }
        
        // Ensure panel is open
        vscode.commands.executeCommand('conditionalVisualizer.start').then(() => {
             const line = editor.selection.active.line + 1; // 1-based
             const steps = LogicParser.parse(editor.document);
             const path = LogicParser.findPathToLine(steps, line);
             
             if (path.length === 0) {
                 vscode.window.showInformationMessage('No conditional logic found leading to this line.');
                 return;
             }

             if (currentPanel) {
                 currentPanel.webview.postMessage({ command: 'tracePath', path: path });
             }
        });
    });

    context.subscriptions.push(startDisposable);
    context.subscriptions.push(traceDisposable);
}

function highlightLine(editor: vscode.TextEditor, lineNumber: number) {
    const lineIndex = lineNumber - 1;
    const range = new vscode.Range(lineIndex, 0, lineIndex, 1000);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
    
    const decorationType = vscode.window.createTextEditorDecorationType({
        backgroundColor: 'rgba(255, 255, 0, 0.3)',
        isWholeLine: true
    });
    
    editor.setDecorations(decorationType, [range]);
}

function getWebviewContent(steps: LogicStep[]) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Conditional Logic</title>
    <style>
        body { font-family: sans-serif; padding: 10px; background-color: var(--vscode-editor-background); color: var(--vscode-editor-foreground); }
        .tree-node { margin-left: 20px; border-left: 1px solid var(--vscode-tree-indentGuidesStroke); }
        .node-content { 
            padding: 5px; 
            cursor: pointer; 
            display: flex; 
            align-items: center;
            border: 1px solid transparent;
            border-radius: 3px;
        }
        .node-content:hover { background-color: var(--vscode-list-hoverBackground); }
        .node-content.active { background-color: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
        .node-content.traced { border-color: #ffcc00; background-color: rgba(255, 204, 0, 0.1); }
        .node-content.alternate { opacity: 0.7; border: 1px dashed var(--vscode-descriptionForeground); }
        
        .toggle { width: 16px; text-align: center; margin-right: 5px; }
        .type { font-weight: bold; color: var(--vscode-symbolIcon-keywordForeground); margin-right: 5px; }
        .condition { font-family: monospace; background: var(--vscode-textBlockQuote-background); padding: 2px 4px; border-radius: 3px; }
        
        .children { display: none; }
        .children.expanded { display: block; }
        .hidden { display: none !important; }
        
        .controls { margin-bottom: 20px; position: sticky; top: 0; background: var(--vscode-editor-background); padding: 10px 0; border-bottom: 1px solid var(--vscode-panel-border); z-index: 100; }
        button { padding: 5px 10px; background-color: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; cursor: pointer; }
        button:hover { background-color: var(--vscode-button-hoverBackground); }
    </style>
</head>
<body>
    <div class="controls">
        <button onclick="stepInto()">Step Into</button>
        <button onclick="stepOver()">Step Over</button>
        <button onclick="stepOut()">Step Out</button>
        <button onclick="resetView()">Reset View</button>
    </div>
    <div id="tree-root"></div>

    <script>
        const vscode = acquireVsCodeApi();
        const steps = ${JSON.stringify(steps)};
        let currentStepId = null;
        let flatList = []; // For easier traversal

        function buildTree(nodes, container) {
            nodes.forEach(node => {
                const wrapper = document.createElement('div');
                wrapper.className = 'tree-wrapper';
                wrapper.id = 'wrapper-' + node.id;
                
                const content = document.createElement('div');
                content.className = 'node-content';
                content.id = 'node-' + node.id;
                content.onclick = (e) => { 
                    e.stopPropagation();
                    selectNode(node.id); 
                    toggleChildren(node.id);
                };
                
                const hasChildren = node.children && node.children.length > 0;
                content.innerHTML = \`
                    <span class="toggle">\${hasChildren ? '▶' : '•'}</span>
                    <span class="type">\${node.type}</span>
                    <span class="condition">\${node.condition || ''}</span>
                    <span style="margin-left:auto; font-size:0.8em; opacity:0.7">Line \${node.startLine}</span>
                \`;
                
                wrapper.appendChild(content);
                
                if (hasChildren) {
                    const childrenContainer = document.createElement('div');
                    childrenContainer.className = 'children tree-node';
                    childrenContainer.id = 'children-' + node.id;
                    buildTree(node.children, childrenContainer);
                    wrapper.appendChild(childrenContainer);
                }
                
                container.appendChild(wrapper);
                
                // Add to flat list for traversal logic
                flatList.push(node);
            });
        }

        function toggleChildren(id) {
            const children = document.getElementById('children-' + id);
            const nodeContent = document.getElementById('node-' + id);
            if (children) {
                if (children.classList.contains('expanded')) {
                    children.classList.remove('expanded');
                    nodeContent.querySelector('.toggle').textContent = '▶';
                } else {
                    children.classList.add('expanded');
                    nodeContent.querySelector('.toggle').textContent = '▼';
                }
            }
        }
        
        function expandNode(id) {
            const children = document.getElementById('children-' + id);
            const nodeContent = document.getElementById('node-' + id);
            if (children && !children.classList.contains('expanded')) {
                children.classList.add('expanded');
                nodeContent.querySelector('.toggle').textContent = '▼';
            }
        }

        function selectNode(id) {
            // Deselect previous
            if (currentStepId) {
                document.getElementById('node-' + currentStepId).classList.remove('active');
            }
            
            currentStepId = id;
            const el = document.getElementById('node-' + id);
            if (el) {
                el.classList.add('active');
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                
                // Find node data
                const node = findNode(steps, id);
                if (node) {
                    vscode.postMessage({
                        command: 'highlightLine',
                        lineNumber: node.startLine
                    });
                }
            }
        }
        
        function findNode(nodes, id) {
            for (const node of nodes) {
                if (node.id === id) return node;
                if (node.children) {
                    const found = findNode(node.children, id);
                    if (found) return found;
                }
            }
            return null;
        }

        // Traversal Logic
        function stepInto() {
            if (!currentStepId) {
                if (steps.length > 0) selectNode(steps[0].id);
                return;
            }
            
            const node = findNode(steps, currentStepId);
            if (node && node.children && node.children.length > 0) {
                expandNode(node.id);
                selectNode(node.children[0].id);
            } else {
                stepOver();
            }
        }
        
        function stepOver() {
            if (!currentStepId) return;
            const node = findNode(steps, currentStepId);
            
            // Find next sibling
            // We need parent to find sibling
            // Or we can use the flat list if we sort it correctly? No, flat list is DFS order.
            // If we use flat list, "Step Over" means skipping all children of current node.
            
            // Let's find parent in the tree structure
            const parent = findParent(steps, currentStepId);
            const siblings = parent ? parent.children : steps;
            const index = siblings.findIndex(n => n.id === currentStepId);
            
            if (index < siblings.length - 1) {
                selectNode(siblings[index + 1].id);
            } else {
                // End of block, maybe step out?
                // For now, do nothing or step out
            }
        }
        
        function stepOut() {
             if (!currentStepId) return;
             const parent = findParent(steps, currentStepId);
             if (parent) {
                 selectNode(parent.id);
             }
        }
        
        function findParent(nodes, id) {
            for (const node of nodes) {
                if (node.children && node.children.some(c => c.id === id)) {
                    return node;
                }
                if (node.children) {
                    const found = findParent(node.children, id);
                    if (found) return found;
                }
            }
            return null;
        }
        
        function resetView() {
            document.querySelectorAll('.tree-wrapper').forEach(el => el.classList.remove('hidden'));
            document.querySelectorAll('.node-content').forEach(el => {
                el.classList.remove('traced');
                el.classList.remove('alternate');
            });
        }

        // Handle messages
        window.addEventListener('message', event => {
            const message = event.data;
            switch (message.command) {
                case 'tracePath':
                    const path = message.path;
                    
                    // Hide all wrappers
                    document.querySelectorAll('.tree-wrapper').forEach(el => el.classList.add('hidden'));
                    document.querySelectorAll('.node-content').forEach(el => {
                        el.classList.remove('traced');
                        el.classList.remove('alternate');
                    });
                    
                    // Show path wrappers and alternates
                    path.forEach(id => {
                        // Show the node itself
                        const wrapper = document.getElementById('wrapper-' + id);
                        if (wrapper) wrapper.classList.remove('hidden');
                        
                        // Expand children container
                        expandNode(id);
                        
                        // Highlight
                        const el = document.getElementById('node-' + id);
                        if (el) el.classList.add('traced');

                        // Show siblings (alternates)
                        let siblings = [];
                        const parent = findParent(steps, id);
                        if (parent) {
                            siblings = parent.children;
                        } else if (steps.some(s => s.id === id)) {
                            siblings = steps;
                        }

                        siblings.forEach(child => {
                            const childWrapper = document.getElementById('wrapper-' + child.id);
                            if (childWrapper) childWrapper.classList.remove('hidden');
                            
                            if (child.id !== id) {
                                const childEl = document.getElementById('node-' + child.id);
                                if (childEl) childEl.classList.add('alternate');
                            }
                        });
                    });
                    
                    // Select the last one
                    if (path.length > 0) {
                        selectNode(path[path.length - 1]);
                    }
                    break;
            }
        });

        // Init
        const root = document.getElementById('tree-root');
        buildTree(steps, root);
    </script>
</body>
</html>`;
}

export function deactivate() {}
