interface FileSystemPermissionHandle {
  queryPermission(descriptor: { mode: "read" | "readwrite" }): Promise<PermissionState>
  requestPermission(descriptor: { mode: "read" | "readwrite" }): Promise<PermissionState>
}

interface FileSystemDirectoryHandle {
  queryPermission(descriptor: { mode: "read" | "readwrite" }): Promise<PermissionState>
  requestPermission(descriptor: { mode: "read" | "readwrite" }): Promise<PermissionState>
}

interface ShowDirectoryPickerOptions {
  id?: string
  mode?: "read" | "readwrite"
  startIn?: FileSystemHandle | string
}

declare function showDirectoryPicker(options?: ShowDirectoryPickerOptions): Promise<FileSystemDirectoryHandle>
