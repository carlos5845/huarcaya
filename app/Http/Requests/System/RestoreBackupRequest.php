<?php

namespace App\Http\Requests\System;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class RestoreBackupRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return $this->user()?->hasRole('Super Admin') ?? false;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'backup_file' => ['required', 'file', 'max:512000'],
            'password' => ['required', 'string', 'current_password'],
        ];
    }

    /**
     * Get custom validation messages in Spanish.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'backup_file.required' => 'Debes seleccionar un archivo de respaldo (.sqlite).',
            'backup_file.file' => 'El respaldo debe ser un archivo válido.',
            'backup_file.max' => 'El archivo de respaldo excede el tamaño máximo permitido (500 MB).',
            'password.required' => 'Debes confirmar tu contraseña de Super Admin para restaurar la base de datos.',
            'password.current_password' => 'La contraseña ingresada no es correcta.',
        ];
    }
}
