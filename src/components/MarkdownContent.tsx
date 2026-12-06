import { Fragment, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { parseMarkdown, type InlineNode } from '../utils/markdown';

interface MarkdownContentProps {
  content: string;
}

function renderInlineNodes(nodes: InlineNode[], keyPrefix: string) {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.value}</Fragment>;
      case 'code':
        return (
          <code
            key={key}
            className="rounded-md border border-slate-700/70 bg-[#0B1221] px-1.5 py-0.5 font-mono text-[0.86em] text-sky-200"
          >
            {node.value}
          </code>
        );
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-slate-50">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic text-slate-200">
            {renderInlineNodes(node.children, key)}
          </em>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-400 underline decoration-sky-400/40 underline-offset-2 transition-colors hover:text-sky-300 hover:decoration-sky-300"
          >
            {node.label}
          </a>
        );
    }
  });
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-800 bg-[#090F1D]">
      <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#0D1528] px-3.5 py-2">
        <span className="font-mono text-xs text-slate-400">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Code copied' : `Copy ${language || 'code'} snippet`}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownContent({ content }: MarkdownContentProps) {
  const blocks = parseMarkdown(content);

  return (
    <div className="space-y-3 text-[15px] leading-[1.65] text-slate-200 sm:text-[15.5px]">
      {blocks.map((block, index) => {
        const key = `block-${index}`;

        switch (block.type) {
          case 'heading': {
            const headingClasses: Record<1 | 2 | 3 | 4, string> = {
              1: 'mt-4 text-lg font-semibold text-slate-50 tracking-tight',
              2: 'mt-4 text-base font-semibold text-slate-50 tracking-tight',
              3: 'mt-3 text-[15px] font-semibold text-slate-100',
              4: 'mt-3 text-sm font-semibold text-slate-100',
            };
            const Tag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4';
            return (
              <Tag key={key} className={headingClasses[block.level]}>
                {renderInlineNodes(block.children, key)}
              </Tag>
            );
          }

          case 'code':
            return <CodeBlock key={key} language={block.language} code={block.code} />;

          case 'ul':
            return (
              <ul key={key} className="list-disc space-y-1.5 pl-5 marker:text-sky-400/70">
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`} className="pl-1">
                    {renderInlineNodes(item, `${key}-li-${itemIdx}`)}
                  </li>
                ))}
              </ul>
            );

          case 'ol':
            return (
              <ol key={key} className="list-decimal space-y-1.5 pl-5 marker:font-mono marker:text-xs marker:text-sky-400/80">
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-ol-${itemIdx}`} className="pl-1">
                    {renderInlineNodes(item, `${key}-ol-${itemIdx}`)}
                  </li>
                ))}
              </ol>
            );

          case 'blockquote':
            return (
              <blockquote
                key={key}
                className="rounded-xl border border-slate-800/90 bg-[#0B1221] px-4 py-3 text-slate-300"
              >
                {renderInlineNodes(block.children, key)}
              </blockquote>
            );

          case 'hr':
            return <hr key={key} className="my-4 border-slate-800/80" />;

          case 'paragraph':
            return (
              <p key={key} className="whitespace-pre-wrap break-words">
                {renderInlineNodes(block.children, key)}
              </p>
            );
        }
      })}
    </div>
  );
}
