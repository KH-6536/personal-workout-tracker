// Shared state for an in-flight task drag. dataTransfer can't be read during
// dragover, so the dragged task's id (and where it was grabbed) lives here.
export const drag: { taskId: string | null; offsetMin: number; duration: number } = {
  taskId: null,
  offsetMin: 0,
  duration: 30,
};
