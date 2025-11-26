import * as vscode from 'vscode';

export interface LogicStep {
    id: string;
    type: string;
    condition: string;
    startLine: number;
    endLine: number;
    children: LogicStep[];
    parentId?: string;
}

export class LogicParser {
    public static parse(document: vscode.TextDocument): LogicStep[] {
        const steps: LogicStep[] = [];
        const text = document.getText();
        const lines = text.split('\n');

        // Regex
        const conditionalRegex = /^\s*(if|else if|while|for|foreach|switch)\s*\((.*)\)/;
        const elseRegex = /^\s*else\s*/;
        // Updated method regex to handle:
        // 1. Optional access modifiers (public, private, etc.)
        // 2. Generic return types with commas (Dictionary<string, double>)
        // 3. Missing access modifiers (default private)
        const methodRegex = /^\s*(?:(public|private|protected|internal|static|virtual|override|async|abstract|new|readonly|extern|unsafe)\s+)*([\w\.<>\[\]\s,]+)\s+(\w+)\s*\(.*?\)/;

        const root: LogicStep = { id: 'root', type: 'root', condition: '', startLine: 0, endLine: lines.length, children: [] };
        
        // Stack can hold a LogicStep or a "Generic" scope (null)
        let stack: (LogicStep | null)[] = [root];
        let pendingStep: LogicStep | undefined = undefined;

        for (let i = 0; i < lines.length; i++) {
            let line = lines[i];
            
            // Clean the line: remove comments and strings to avoid false brace counting
            let cleanLine = this.removeCommentsAndStrings(line);
            const trimmed = cleanLine.trim();
            
            if (!trimmed) continue;

            let lineToProcess = trimmed;
            
            // 1. Handle Start-of-line Closing Braces
            // Loop to handle multiple closing braces at start e.g. "}}}"
            while (lineToProcess.startsWith('}')) {
                if (stack.length > 1) {
                    const popped = stack.pop();
                    if (popped) popped.endLine = i + 1;
                }
                lineToProcess = lineToProcess.substring(1).trim();
            }

            // 2. Check for New Steps
            // We use the original line for matching logic (to keep conditions intact), 
            // but we use cleanLine for brace counting.
            
            const methodMatch = line.match(methodRegex);
            const condMatch = line.match(conditionalRegex);
            const elseMatch = elseRegex.test(line);

            // Filter out false positives for methods (e.g. "else if", "if", "while" being detected as methods)
            let validMethodMatch = methodMatch;
            if (validMethodMatch) {
                const name = validMethodMatch[3]; // Group 3 is the name in the new regex
                const keywords = ['if', 'else', 'while', 'for', 'foreach', 'switch', 'catch', 'using', 'lock', 'fixed', 'return', 'throw', 'new', 'await'];
                if (keywords.includes(name)) {
                    validMethodMatch = null;
                }
            }

            // Handle Pending Step from previous line
            if (pendingStep) {
                if (lineToProcess.startsWith('{')) {
                    stack.push(pendingStep);
                    pendingStep = undefined;
                    lineToProcess = lineToProcess.substring(1).trim();
                } else {
                    (pendingStep as LogicStep).endLine = i; 
                    pendingStep = undefined;
                }
            }

            if (validMethodMatch || condMatch || elseMatch) {
                const step: LogicStep = {
                    id: `step_${i}`,
                    type: validMethodMatch ? 'method' : (condMatch ? condMatch[1] : 'else'),
                    condition: validMethodMatch ? validMethodMatch[3] : (condMatch ? condMatch[2] : 'true'),
                    startLine: i + 1,
                    endLine: i + 1, // Default
                    children: []
                };

                const parent = this.findNearestParent(stack);
                parent.children.push(step);
                step.parentId = parent.id;

                if (lineToProcess.includes('{')) {
                    stack.push(step);
                    // Remove the { from lineToProcess so we don't count it again as generic
                    lineToProcess = lineToProcess.replace('{', ''); 
                } else {
                    pendingStep = step;
                }
            } 
            
            // 3. Handle remaining braces in the line
            // We iterate through the remaining characters in lineToProcess
            for (const char of lineToProcess) {
                if (char === '{') {
                    stack.push(null); // Generic scope
                } else if (char === '}') {
                    if (stack.length > 1) {
                        const popped = stack.pop();
                        if (popped) popped.endLine = i + 1;
                    }
                }
            }
        }

        return root.children;
    }

    private static removeCommentsAndStrings(line: string): string {
        let result = '';
        let inString = false;
        let inChar = false;
        
        for (let i = 0; i < line.length; i++) {
            const char = line[i];
            const nextChar = line[i + 1];
            
            if (!inString && !inChar) {
                if (char === '/' && nextChar === '/') {
                    break; // Comment starts, ignore rest of line
                }
                if (char === '"') {
                    inString = true;
                    result += ' '; 
                    continue;
                }
                if (char === '\'') {
                    inChar = true;
                    result += ' ';
                    continue;
                }
                result += char;
            } else {
                // Inside string or char
                if (char === '\\') {
                    i++; // Skip escaped char
                } else if ((inString && char === '"') || (inChar && char === '\'')) {
                    inString = false;
                    inChar = false;
                }
            }
        }
        return result;
    }

    private static findNearestParent(stack: (LogicStep | null)[]): LogicStep {
        for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i]) return stack[i]!;
        }
        return stack[0]!; // Should be root
    }

    public static findPathToLine(steps: LogicStep[], line: number): string[] {
        for (const step of steps) {
            // Check if line is within this step
            // Use a loose check for endLine to handle parsing errors (assume 999999 if not set properly?)
            // But our parser sets defaults.
            
            if (line >= step.startLine && line <= step.endLine) {
                const path = [step.id];
                const childPath = this.findPathToLine(step.children, line);
                return path.concat(childPath);
            }
        }
        return [];
    }
}
