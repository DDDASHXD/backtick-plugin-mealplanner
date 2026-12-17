# Use Backtick’s UI components

Native clients can use the same React components as Backtick. For example, when a new app version changes the focus ring on `Input`, your plugin gets that change after the app reloads. The plugin ZIP can stay the same as long as its props remain compatible.

Use **Backtick 0.0.6 or newer and SDK 1.3.0 or newer**. For an older project, run `npm install -D @backticknotes/plugin-sdk@1.3.0` and rebuild with the updated CLI. The CLI leaves the host import in the client bundle for Backtick to resolve. Older hosts that lack this module fail during client activation.

## Try a native form

Set `"client": true` in the manifest. For this example, replace the starter’s `src/client.ts` with `src/client.tsx`. Keep only one of those files because the packer checks `.ts` first.

```tsx
import type { Client } from "@backticknotes/plugin-sdk"
import { Button, Input, Label, toast } from "@backticknotes/plugin-sdk/host-ui"

export default function activate(api: Client) {
  const { Card, CardContent } = api.ui

  function Preview() {
    return (
      <Card>
        <CardContent>
          <form onSubmit={event => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            toast(String(data.get("title")))
          }}>
            <Label htmlFor="preview-title">Title</Label>
            <Input id="preview-title" name="title" required />
            <Button type="submit" variant="outline">Preview</Button>
          </form>
        </CardContent>
      </Card>
    )
  }

  api.route("title-preview", Preview)
}
```

Run `npm run typecheck` and `npm run build`, then [install and activate](install-and-run.md) the ZIP. Open `/w/<slug>/title-preview` in your workspace. Enter a title and select **Preview**. The app displays a toast without saving a note. Backtick already mounts the toaster.

## Choose a component

Direct imports and `api.ui` share the same component references. Direct imports work at module scope. Use `api.ui` inside activation when you also need shell-specific helpers such as `ActionContextMenu`, `ActionMenuItems` or the lazy `NoteCard`.

| Task | Components and helpers |
| --- | --- |
| Collect input | Input, InputGroup, Textarea, Label, Button, Checkbox, Switch |
| Choose values | Combobox, Select, Toggle, ToggleGroup |
| Organize content | Card, Frame, ScrollArea, Separator, Tabs, Breadcrumb |
| Open menus and overlays | Command, Dialog, DropdownMenu, Popover, Sheet, Tooltip |
| Show identity and status | Avatar, Badge, Progress, toast |

See the [export list](https://github.com/DDDASHXD/Backtick/blob/v0.0.6/lib/plugins/host-ui.ts) and [typed component props](https://github.com/DDDASHXD/backtick-plugin-sdk/tree/v1.3.0/host-ui) for subcomponents and variants.

## Styling and entry points

- Backtick supplies component styles and theme variables. Scope your own layout CSS to the plugin. Custom Tailwind classes need to be compiled by your project.
- Use this module only in native client code, including [document editors](documents.md). Keep imports out of shared modules loaded by server entries or background jobs.
- [Views](views.md) and [custom settings](settings.md) use separate roots. Keep using `@backticknotes/plugin-sdk/ui` and `@backticknotes/plugin-sdk/ui.css` there. Those controls ship in the ZIP and change when you rebuild.
