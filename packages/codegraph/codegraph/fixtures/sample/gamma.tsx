// Sample workspace: gamma module. The VARIANT_ICONS const keeps JSX at the
// TOP level (like a component's icon table), which the plain TypeScript
// grammar cannot parse — only the JSX-capable grammar extracts the component
// below and its call edge to toolRowModel.
const VARIANT_ICONS: Record<string, unknown> = {
  search: <IconSearchOutline16 size={14} />,
  read: <IconBrowseOutline16 size={14} />,
}

export function GammaCard({ toolName }: { toolName: string }) {
  const model = toolRowModel(toolName)
  return <ToolRow title={model.title} />
}

export function toolRowModel(name: string): { title: string } {
  return { title: name }
}
