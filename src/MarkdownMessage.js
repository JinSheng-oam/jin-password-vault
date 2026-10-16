import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const plugins = [remarkGfm]
const safeUrl = value => {
  try {
    const url = new URL(value)
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : ''
  } catch (error) { return '' }
}

function MarkdownLink ({ href, children, title }) {
  const url = safeUrl(href)
  if (!url) return <span>{children}</span>
  return (
    <a href={url} title={title} target='_blank' rel='noopener noreferrer' onClick={event => {
      if (window.utools?.shellOpenExternal) {
        event.preventDefault()
        window.utools.shellOpenExternal(url)
      }
    }}>{children}</a>
  )
}

const components = {
  a: MarkdownLink,
  // External image requests could expose private message data without a click.
  img: ({ src, alt }) => <MarkdownLink href={src}>图片：{alt || '查看图片'}</MarkdownLink>,
  table: ({ children }) => (
    <div className='ai-vault-markdown-table' role='region' aria-label='表格（可横向滚动）' tabIndex={0}>
      <table>{children}</table>
    </div>
  )
}

export default React.memo(function MarkdownMessage ({ content }) {
  return <ReactMarkdown className='ai-vault-markdown' remarkPlugins={plugins} components={components} transformLinkUri={safeUrl} skipHtml>{content}</ReactMarkdown>
})
