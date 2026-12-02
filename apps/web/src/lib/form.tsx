'use client';

import { Form } from 'antd';
import type { ReactElement } from 'react';
import {
  Controller,
  type Control,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
  type UseFormSetError,
} from 'react-hook-form';
import { ApiError } from './api';

interface FieldProps<T extends FieldValues, N extends FieldPath<T>> {
  control: Control<T>;
  name: N;
  label?: string;
  required?: boolean;
  help?: string;
  render: (field: ControllerRenderProps<T, N>) => ReactElement;
}

/** React Hook Form field rendered as an Ant Design form item with its validation message. */
export function Field<T extends FieldValues, N extends FieldPath<T>>({
  control,
  name,
  label,
  required,
  help,
  render,
}: FieldProps<T, N>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Form.Item
          label={label}
          required={required}
          validateStatus={fieldState.error ? 'error' : undefined}
          help={fieldState.error?.message ?? help}
        >
          {render(field)}
        </Form.Item>
      )}
    />
  );
}

/**
 * Shows server-side validation errors on the matching fields.
 * Returns the message to display when the error is not tied to a field.
 */
export function applyServerErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>): string {
  if (error instanceof ApiError) {
    if (error.errors) {
      for (const [field, messages] of Object.entries(error.errors)) {
        setError(field as FieldPath<T>, { message: messages[0] });
      }
    }
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}
