export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      cabys_codes: {
        Row: {
          active: boolean
          added_manually: boolean
          categories: NonNullable<Json>
          category_1: string | null
          category_2: string | null
          code: string
          created_at: string
          description: string
          description_search: string
          filter_rule: string | null
          source: string
          tax_rate: number | null
          tax_raw: string | null
          updated_at: string
          version_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          added_manually?: boolean
          categories?: NonNullable<Json>
          category_1?: string | null
          category_2?: string | null
          code: string
          created_at?: string
          description: string
          description_search: string
          filter_rule?: string | null
          source: string
          tax_rate?: number | null
          tax_raw?: string | null
          updated_at?: string
          version_id?: string | null
        }
        Update: {
          active?: boolean
          added_manually?: boolean
          categories?: NonNullable<Json>
          category_1?: string | null
          category_2?: string | null
          code?: string
          created_at?: string
          description?: string
          description_search?: string
          filter_rule?: string | null
          source?: string
          tax_rate?: number | null
          tax_raw?: string | null
          updated_at?: string
          version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cabys_codes_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "cabys_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      cabys_import_runs: {
        Row: {
          created_at: string
          created_by: string | null
          errors: NonNullable<Json>
          file_name: string | null
          finished_at: string | null
          id: string
          inserted_rows: number
          matched_rows: number
          rejected_rows: number
          rules: NonNullable<Json>
          source: string
          status: string
          total_rows: number
          unchanged_rows: number
          updated_rows: number
          version_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          errors?: NonNullable<Json>
          file_name?: string | null
          finished_at?: string | null
          id?: string
          inserted_rows?: number
          matched_rows?: number
          rejected_rows?: number
          rules?: NonNullable<Json>
          source: string
          status?: string
          total_rows?: number
          unchanged_rows?: number
          updated_rows?: number
          version_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          errors?: NonNullable<Json>
          file_name?: string | null
          finished_at?: string | null
          id?: string
          inserted_rows?: number
          matched_rows?: number
          rejected_rows?: number
          rules?: NonNullable<Json>
          source?: string
          status?: string
          total_rows?: number
          unchanged_rows?: number
          updated_rows?: number
          version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cabys_import_runs_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "cabys_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      cabys_versions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          label: string
          notes: string | null
          source: string
          source_url: string | null
          valid_from: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          label: string
          notes?: string | null
          source: string
          source_url?: string | null
          valid_from?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string
          notes?: string | null
          source?: string
          source_url?: string | null
          valid_from?: string | null
        }
        Relationships: []
      }
      cash_cuts: {
        Row: {
          cashier_id: string
          closed_at: string
          counted_cash: number
          created_at: string
          denominations: Json | null
          difference: number
          id: string
          invoice_count: number
          notes: string | null
          opened_at: string | null
          system_card: number
          system_cash: number
          system_total: number
        }
        ComputedFields: never
        Insert: {
          cashier_id: string
          closed_at?: string
          counted_cash?: number
          created_at?: string
          denominations?: Json | null
          difference?: number
          id?: string
          invoice_count?: number
          notes?: string | null
          opened_at?: string | null
          system_card?: number
          system_cash?: number
          system_total?: number
        }
        Update: {
          cashier_id?: string
          closed_at?: string
          counted_cash?: number
          created_at?: string
          denominations?: Json | null
          difference?: number
          id?: string
          invoice_count?: number
          notes?: string | null
          opened_at?: string | null
          system_card?: number
          system_cash?: number
          system_total?: number
        }
        Relationships: []
      }
      cash_registers: {
        Row: {
          active: boolean
          created_at: string
          gti_terminal: number | null
          id: string
          name: string
          supermarket_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          gti_terminal?: number | null
          id?: string
          name: string
          supermarket_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          gti_terminal?: number | null
          id?: string
          name?: string
          supermarket_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_registers_supermarket_id_fkey"
            columns: ["supermarket_id"]
            isOneToOne: false
            referencedRelation: "supermarkets"
            referencedColumns: ["id"]
          },
        ]
      }
      cashier_access_settings: {
        Row: {
          id: boolean
          restriction_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          restriction_enabled?: boolean
        }
        Update: {
          id?: boolean
          restriction_enabled?: boolean
        }
        Relationships: []
      }
      cashier_allowed_ips: {
        Row: {
          created_at: string
          description: string
          id: string
          ip_address: unknown
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          id?: string
          ip_address: unknown
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          ip_address?: unknown
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      comprobantes_electronicos: {
        Row: {
          ambiente: string
          cash_register_id: string | null
          cashier_id: string | null
          clave_numerica: string | null
          codigo_actividad: string | null
          comprobante_original_id: string | null
          consecutivo: string
          consecutivo_gti: string | null
          created_at: string
          created_by: string | null
          descuento_total: number
          doc_type: string | null
          estado: string
          fecha_emision: string
          fiscal_input: Json | null
          gti_codigo: string | null
          gti_detalle: string | null
          gti_error: string | null
          gti_estado: string | null
          gti_fecha: string | null
          gti_id_documento: string | null
          gti_num_carga: string | null
          gti_num_cuenta: string | null
          gti_num_doc: string | null
          gti_num_interno: string | null
          gti_respuesta: Json | null
          gti_sucursal: number | null
          gti_terminal: number | null
          hacienda_consultado_at: string | null
          hacienda_estado: string | null
          hacienda_mensaje: string | null
          hacienda_respuesta: Json | null
          id: string
          idempotency_key: string
          impuesto_total: number
          intentos: number
          invoice_id: string | null
          is_integration_test: boolean
          issued_at: string | null
          lock_token: string | null
          locked_at: string | null
          locked_by: string | null
          moneda: string
          needs_admin_review: boolean
          numero_factura_interno: string
          original_emission_at: string | null
          payload_solicitud: Json | null
          pdf_url: string | null
          proximo_intento_at: string | null
          receptor_correo: string | null
          receptor_identificacion: string | null
          receptor_nombre: string | null
          receptor_tipo_id: string | null
          referencia: Json | null
          request_fiscal: Json | null
          request_fiscal_at: string | null
          status: string
          subtotal: number
          supermarket_id: string | null
          tipo_cambio: number | null
          tipo_comprobante: string
          total: number
          ultimo_intento_at: string | null
          updated_at: string
          xml_firmado: string | null
          xml_respuesta: string | null
        }
        ComputedFields: never
        Insert: {
          ambiente?: string
          cash_register_id?: string | null
          cashier_id?: string | null
          clave_numerica?: string | null
          codigo_actividad?: string | null
          comprobante_original_id?: string | null
          consecutivo?: string
          consecutivo_gti?: string | null
          created_at?: string
          created_by?: string | null
          descuento_total?: number
          doc_type?: string | null
          estado?: string
          fecha_emision?: string
          fiscal_input?: Json | null
          gti_codigo?: string | null
          gti_detalle?: string | null
          gti_error?: string | null
          gti_estado?: string | null
          gti_fecha?: string | null
          gti_id_documento?: string | null
          gti_num_carga?: string | null
          gti_num_cuenta?: string | null
          gti_num_doc?: string | null
          gti_num_interno?: string | null
          gti_respuesta?: Json | null
          gti_sucursal?: number | null
          gti_terminal?: number | null
          hacienda_consultado_at?: string | null
          hacienda_estado?: string | null
          hacienda_mensaje?: string | null
          hacienda_respuesta?: Json | null
          id?: string
          idempotency_key?: string
          impuesto_total?: number
          intentos?: number
          invoice_id?: string | null
          is_integration_test?: boolean
          issued_at?: string | null
          lock_token?: string | null
          locked_at?: string | null
          locked_by?: string | null
          moneda?: string
          needs_admin_review?: boolean
          numero_factura_interno: string
          original_emission_at?: string | null
          payload_solicitud?: Json | null
          pdf_url?: string | null
          proximo_intento_at?: string | null
          receptor_correo?: string | null
          receptor_identificacion?: string | null
          receptor_nombre?: string | null
          receptor_tipo_id?: string | null
          referencia?: Json | null
          request_fiscal?: Json | null
          request_fiscal_at?: string | null
          status?: string
          subtotal?: number
          supermarket_id?: string | null
          tipo_cambio?: number | null
          tipo_comprobante: string
          total?: number
          ultimo_intento_at?: string | null
          updated_at?: string
          xml_firmado?: string | null
          xml_respuesta?: string | null
        }
        Update: {
          ambiente?: string
          cash_register_id?: string | null
          cashier_id?: string | null
          clave_numerica?: string | null
          codigo_actividad?: string | null
          comprobante_original_id?: string | null
          consecutivo?: string
          consecutivo_gti?: string | null
          created_at?: string
          created_by?: string | null
          descuento_total?: number
          doc_type?: string | null
          estado?: string
          fecha_emision?: string
          fiscal_input?: Json | null
          gti_codigo?: string | null
          gti_detalle?: string | null
          gti_error?: string | null
          gti_estado?: string | null
          gti_fecha?: string | null
          gti_id_documento?: string | null
          gti_num_carga?: string | null
          gti_num_cuenta?: string | null
          gti_num_doc?: string | null
          gti_num_interno?: string | null
          gti_respuesta?: Json | null
          gti_sucursal?: number | null
          gti_terminal?: number | null
          hacienda_consultado_at?: string | null
          hacienda_estado?: string | null
          hacienda_mensaje?: string | null
          hacienda_respuesta?: Json | null
          id?: string
          idempotency_key?: string
          impuesto_total?: number
          intentos?: number
          invoice_id?: string | null
          is_integration_test?: boolean
          issued_at?: string | null
          lock_token?: string | null
          locked_at?: string | null
          locked_by?: string | null
          moneda?: string
          needs_admin_review?: boolean
          numero_factura_interno?: string
          original_emission_at?: string | null
          payload_solicitud?: Json | null
          pdf_url?: string | null
          proximo_intento_at?: string | null
          receptor_correo?: string | null
          receptor_identificacion?: string | null
          receptor_nombre?: string | null
          receptor_tipo_id?: string | null
          referencia?: Json | null
          request_fiscal?: Json | null
          request_fiscal_at?: string | null
          status?: string
          subtotal?: number
          supermarket_id?: string | null
          tipo_cambio?: number | null
          tipo_comprobante?: string
          total?: number
          ultimo_intento_at?: string | null
          updated_at?: string
          xml_firmado?: string | null
          xml_respuesta?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comprobantes_electronicos_cash_register_id_fkey"
            columns: ["cash_register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comprobantes_electronicos_comprobante_original_id_fkey"
            columns: ["comprobante_original_id"]
            isOneToOne: false
            referencedRelation: "comprobantes_electronicos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comprobantes_electronicos_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comprobantes_electronicos_supermarket_id_fkey"
            columns: ["supermarket_id"]
            isOneToOne: false
            referencedRelation: "supermarkets"
            referencedColumns: ["id"]
          },
        ]
      }
      comprobantes_logs: {
        Row: {
          accion: string
          actor_id: string | null
          comprobante_id: string | null
          created_at: string
          estado_resultado: string | null
          finished_at: string | null
          gti_error: string | null
          gti_estado: string | null
          gti_fecha: string | null
          gti_num_carga: string | null
          http_status: number | null
          id: string
          mensaje: string | null
          request_payload: Json | null
          response_payload: Json | null
          respuestas: Json | null
          started_at: string | null
          status_after: string | null
          status_before: string | null
        }
        ComputedFields: never
        Insert: {
          accion: string
          actor_id?: string | null
          comprobante_id?: string | null
          created_at?: string
          estado_resultado?: string | null
          finished_at?: string | null
          gti_error?: string | null
          gti_estado?: string | null
          gti_fecha?: string | null
          gti_num_carga?: string | null
          http_status?: number | null
          id?: string
          mensaje?: string | null
          request_payload?: Json | null
          response_payload?: Json | null
          respuestas?: Json | null
          started_at?: string | null
          status_after?: string | null
          status_before?: string | null
        }
        Update: {
          accion?: string
          actor_id?: string | null
          comprobante_id?: string | null
          created_at?: string
          estado_resultado?: string | null
          finished_at?: string | null
          gti_error?: string | null
          gti_estado?: string | null
          gti_fecha?: string | null
          gti_num_carga?: string | null
          http_status?: number | null
          id?: string
          mensaje?: string | null
          request_payload?: Json | null
          response_payload?: Json | null
          respuestas?: Json | null
          started_at?: string | null
          status_after?: string | null
          status_before?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comprobantes_logs_comprobante_id_fkey"
            columns: ["comprobante_id"]
            isOneToOne: false
            referencedRelation: "comprobantes_electronicos"
            referencedColumns: ["id"]
          },
        ]
      }
      emisor_config: {
        Row: {
          actividad_economica: string
          activo: boolean
          ambiente: string
          barrio: string | null
          canton: string
          cedula_numero: string
          cedula_tipo: string
          certificado_cargado: boolean
          consecutivo_factura: number
          consecutivo_nota_credito: number
          consecutivo_tiquete: number
          correo_electronico: string
          created_at: string
          distrito: string
          emision_habilitada: boolean
          gti_api_url: string | null
          gti_num_cuenta: string | null
          gti_usuario: string | null
          id: string
          nombre_comercial: string | null
          otras_senas: string | null
          provincia: string
          razon_social: string
          sucursal: string
          telefono: string | null
          telefono_codigo_pais: string | null
          terminal: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actividad_economica: string
          activo?: boolean
          ambiente?: string
          barrio?: string | null
          canton?: string
          cedula_numero: string
          cedula_tipo?: string
          certificado_cargado?: boolean
          consecutivo_factura?: number
          consecutivo_nota_credito?: number
          consecutivo_tiquete?: number
          correo_electronico: string
          created_at?: string
          distrito?: string
          emision_habilitada?: boolean
          gti_api_url?: string | null
          gti_num_cuenta?: string | null
          gti_usuario?: string | null
          id?: string
          nombre_comercial?: string | null
          otras_senas?: string | null
          provincia?: string
          razon_social: string
          sucursal?: string
          telefono?: string | null
          telefono_codigo_pais?: string | null
          terminal?: string
          updated_at?: string
        }
        Update: {
          actividad_economica?: string
          activo?: boolean
          ambiente?: string
          barrio?: string | null
          canton?: string
          cedula_numero?: string
          cedula_tipo?: string
          certificado_cargado?: boolean
          consecutivo_factura?: number
          consecutivo_nota_credito?: number
          consecutivo_tiquete?: number
          correo_electronico?: string
          created_at?: string
          distrito?: string
          emision_habilitada?: boolean
          gti_api_url?: string | null
          gti_num_cuenta?: string | null
          gti_usuario?: string | null
          id?: string
          nombre_comercial?: string | null
          otras_senas?: string | null
          provincia?: string
          razon_social?: string
          sucursal?: string
          telefono?: string | null
          telefono_codigo_pais?: string | null
          terminal?: string
          updated_at?: string
        }
        Relationships: []
      }
      inventory_adjustment_requests: {
        Row: {
          adjustment_type: string
          created_at: string
          id: string
          product_id: string
          quantity: number
          reason: string | null
          requested_by: string
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adjustment_type: string
          created_at?: string
          id?: string
          product_id: string
          quantity: number
          reason?: string | null
          requested_by: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          adjustment_type?: string
          created_at?: string
          id?: string
          product_id?: string
          quantity?: number
          reason?: string | null
          requested_by?: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_adjustment_requests_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          created_at: string
          id: string
          movement_type: string
          new_stock: number | null
          notes: string | null
          previous_stock: number | null
          product_id: string
          quantity: number
          reference_id: string | null
          reference_type: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          movement_type: string
          new_stock?: number | null
          notes?: string | null
          previous_stock?: number | null
          product_id: string
          quantity: number
          reference_id?: string | null
          reference_type?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          movement_type?: string
          new_stock?: number | null
          notes?: string | null
          previous_stock?: number | null
          product_id?: string
          quantity?: number
          reference_id?: string | null
          reference_type?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_items: {
        Row: {
          cabys_code: string | null
          created_at: string
          discount: number
          discount_amount: number
          discount_code: string | null
          discount_detail: string | null
          gross_amount: number | null
          gti_unit_code: number | null
          id: string
          invoice_id: string
          is_service: boolean
          line_number: number | null
          line_total: number
          product_code: string | null
          product_id: string | null
          product_name: string
          quantity: number
          tax_amount: number
          tax_code: number | null
          tax_rate: number
          tax_rate_code: number | null
          unit: string | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          cabys_code?: string | null
          created_at?: string
          discount?: number
          discount_amount?: number
          discount_code?: string | null
          discount_detail?: string | null
          gross_amount?: number | null
          gti_unit_code?: number | null
          id?: string
          invoice_id: string
          is_service?: boolean
          line_number?: number | null
          line_total: number
          product_code?: string | null
          product_id?: string | null
          product_name: string
          quantity: number
          tax_amount?: number
          tax_code?: number | null
          tax_rate?: number
          tax_rate_code?: number | null
          unit?: string | null
          unit_price: number
        }
        Update: {
          cabys_code?: string | null
          created_at?: string
          discount?: number
          discount_amount?: number
          discount_code?: string | null
          discount_detail?: string | null
          gross_amount?: number | null
          gti_unit_code?: number | null
          id?: string
          invoice_id?: string
          is_service?: boolean
          line_number?: number | null
          line_total?: number
          product_code?: string | null
          product_id?: string | null
          product_name?: string
          quantity?: number
          tax_amount?: number
          tax_code?: number | null
          tax_rate?: number
          tax_rate_code?: number | null
          unit?: string | null
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          cash_register_id: string | null
          cashier_id: string
          client_request_id: string | null
          created_at: string
          customer_email: string | null
          customer_id_number: string | null
          customer_name: string | null
          discount_total: number
          document_type: string
          id: string
          invoice_number: string
          notes: string | null
          payment_method: string
          receptor_tipo_ident: number | null
          status: string
          subtotal: number
          supermarket_id: string | null
          tax_total: number
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cash_register_id?: string | null
          cashier_id: string
          client_request_id?: string | null
          created_at?: string
          customer_email?: string | null
          customer_id_number?: string | null
          customer_name?: string | null
          discount_total?: number
          document_type?: string
          id?: string
          invoice_number?: string
          notes?: string | null
          payment_method?: string
          receptor_tipo_ident?: number | null
          status?: string
          subtotal?: number
          supermarket_id?: string | null
          tax_total?: number
          total?: number
          updated_at?: string
        }
        Update: {
          cash_register_id?: string | null
          cashier_id?: string
          client_request_id?: string | null
          created_at?: string
          customer_email?: string | null
          customer_id_number?: string | null
          customer_name?: string | null
          discount_total?: number
          document_type?: string
          id?: string
          invoice_number?: string
          notes?: string | null
          payment_method?: string
          receptor_tipo_ident?: number | null
          status?: string
          subtotal?: number
          supermarket_id?: string | null
          tax_total?: number
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_cash_register_id_fkey"
            columns: ["cash_register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_supermarket_id_fkey"
            columns: ["supermarket_id"]
            isOneToOne: false
            referencedRelation: "supermarkets"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_details: {
        Row: {
          amount: number
          change: number | null
          created_at: string
          gti_code: string | null
          id: string
          invoice_id: string
          method: string
          received: number | null
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          change?: number | null
          created_at?: string
          gti_code?: string | null
          id?: string
          invoice_id: string
          method: string
          received?: number | null
          reference?: string | null
        }
        Update: {
          amount?: number
          change?: number | null
          created_at?: string
          gti_code?: string | null
          id?: string
          invoice_id?: string
          method?: string
          received?: number | null
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_details_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      product_tax_changes: {
        Row: {
          cabys_after: string | null
          cabys_before: string | null
          cabys_version_id: string | null
          changed_by: string | null
          created_at: string
          id: string
          product_code: string | null
          product_id: string
          product_name: string | null
          reason: string
          tax_rate_after: number | null
          tax_rate_before: number | null
          tax_rate_code_after: number | null
          tax_rate_code_before: number | null
        }
        ComputedFields: never
        Insert: {
          cabys_after?: string | null
          cabys_before?: string | null
          cabys_version_id?: string | null
          changed_by?: string | null
          created_at?: string
          id?: string
          product_code?: string | null
          product_id: string
          product_name?: string | null
          reason: string
          tax_rate_after?: number | null
          tax_rate_before?: number | null
          tax_rate_code_after?: number | null
          tax_rate_code_before?: number | null
        }
        Update: {
          cabys_after?: string | null
          cabys_before?: string | null
          cabys_version_id?: string | null
          changed_by?: string | null
          created_at?: string
          id?: string
          product_code?: string | null
          product_id?: string
          product_name?: string | null
          reason?: string
          tax_rate_after?: number | null
          tax_rate_before?: number | null
          tax_rate_code_after?: number | null
          tax_rate_code_before?: number | null
        }
        Relationships: []
      }
      products: {
        Row: {
          active: boolean
          cabys_code: string | null
          category: string | null
          category_id: string | null
          code: string
          cost: number | null
          cost_price: number
          created_at: string
          description: string | null
          fiscal_confirmed_at: string | null
          fiscal_confirmed_by: string | null
          gti_unit_code: number | null
          id: string
          is_service: boolean
          is_test: boolean
          min_stock: number
          name: string
          price: number
          stock: number
          tax_code: number | null
          tax_rate: number
          tax_rate_code: number | null
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cabys_code?: string | null
          category?: string | null
          category_id?: string | null
          code: string
          cost?: number | null
          cost_price?: number
          created_at?: string
          description?: string | null
          fiscal_confirmed_at?: string | null
          fiscal_confirmed_by?: string | null
          gti_unit_code?: number | null
          id?: string
          is_service?: boolean
          is_test?: boolean
          min_stock?: number
          name: string
          price: number
          stock?: number
          tax_code?: number | null
          tax_rate?: number
          tax_rate_code?: number | null
          unit?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          cabys_code?: string | null
          category?: string | null
          category_id?: string | null
          code?: string
          cost?: number | null
          cost_price?: number
          created_at?: string
          description?: string | null
          fiscal_confirmed_at?: string | null
          fiscal_confirmed_by?: string | null
          gti_unit_code?: number | null
          id?: string
          is_service?: boolean
          is_test?: boolean
          min_stock?: number
          name?: string
          price?: number
          stock?: number
          tax_code?: number | null
          tax_rate?: number
          tax_rate_code?: number | null
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_cabys_code_fkey"
            columns: ["cabys_code"]
            isOneToOne: false
            referencedRelation: "cabys_codes"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          cash_register_id: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          supermarket_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cash_register_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          supermarket_id?: string | null
          updated_at?: string
        }
        Update: {
          cash_register_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          supermarket_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_cash_register_id_fkey"
            columns: ["cash_register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_supermarket_id_fkey"
            columns: ["supermarket_id"]
            isOneToOne: false
            referencedRelation: "supermarkets"
            referencedColumns: ["id"]
          },
        ]
      }
      supermarkets: {
        Row: {
          active: boolean
          address: string | null
          codigo_actividad: string | null
          created_at: string
          gti_sucursal: number | null
          id: string
          name: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string | null
          codigo_actividad?: string | null
          created_at?: string
          gti_sucursal?: number | null
          id?: string
          name: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string | null
          codigo_actividad?: string | null
          created_at?: string
          gti_sucursal?: number | null
          id?: string
          name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accounting_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_set_user_role: {
        Args: {
          p_grant: boolean
          p_role: Database["public"]["Enums"]["app_role"]
          p_user_id: string
        }
        Returns: undefined
      }
      auth_has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: boolean
      }
      cabys_import_batch: {
        Args: { p_rows: Json; p_run_id: string }
        Returns: Json
      }
      cabys_import_finish: {
        Args: {
          p_errors: Json
          p_failed?: boolean
          p_matched_rows: number
          p_run_id: string
          p_total_rows: number
        }
        Returns: undefined
      }
      cabys_import_start: {
        Args: {
          p_file_name: string
          p_label: string
          p_rules: Json
          p_source_url: string
          p_valid_from: string
        }
        Returns: string
      }
      cabys_normalize: { Args: { _t: string }; Returns: string }
      cabys_search: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          category_1: string
          category_2: string
          code: string
          description: string
          tax_rate: number
        }[]
      }
      cabys_search_fiscal: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          category_1: string
          code: string
          description: string
          tax_rate: number
          tax_rate_code: number
          tax_raw: string
        }[]
      }
      cabys_tarifa_code: {
        Args: { _rate: number; _raw: string }
        Returns: number
      }
      fiscal_claim: {
        Args: { p_actor: string; p_comprobante_id: string }
        Returns: {
          ambiente: string
          cash_register_id: string | null
          cashier_id: string | null
          clave_numerica: string | null
          codigo_actividad: string | null
          comprobante_original_id: string | null
          consecutivo: string
          consecutivo_gti: string | null
          created_at: string
          created_by: string | null
          descuento_total: number
          doc_type: string | null
          estado: string
          fecha_emision: string
          fiscal_input: Json | null
          gti_codigo: string | null
          gti_detalle: string | null
          gti_error: string | null
          gti_estado: string | null
          gti_fecha: string | null
          gti_id_documento: string | null
          gti_num_carga: string | null
          gti_num_cuenta: string | null
          gti_num_doc: string | null
          gti_num_interno: string | null
          gti_respuesta: Json | null
          gti_sucursal: number | null
          gti_terminal: number | null
          hacienda_consultado_at: string | null
          hacienda_estado: string | null
          hacienda_mensaje: string | null
          hacienda_respuesta: Json | null
          id: string
          idempotency_key: string
          impuesto_total: number
          intentos: number
          invoice_id: string | null
          is_integration_test: boolean
          issued_at: string | null
          lock_token: string | null
          locked_at: string | null
          locked_by: string | null
          moneda: string
          needs_admin_review: boolean
          numero_factura_interno: string
          original_emission_at: string | null
          payload_solicitud: Json | null
          pdf_url: string | null
          proximo_intento_at: string | null
          receptor_correo: string | null
          receptor_identificacion: string | null
          receptor_nombre: string | null
          receptor_tipo_id: string | null
          referencia: Json | null
          request_fiscal: Json | null
          request_fiscal_at: string | null
          status: string
          subtotal: number
          supermarket_id: string | null
          tipo_cambio: number | null
          tipo_comprobante: string
          total: number
          ultimo_intento_at: string | null
          updated_at: string
          xml_firmado: string | null
          xml_respuesta: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "comprobantes_electronicos"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      fiscal_query_claim: {
        Args: { p_actor: string; p_comprobante_id: string }
        Returns: string
      }
      fiscal_requeue: {
        Args: {
          p_actor: string
          p_comprobante_id: string
          p_reason: string
          p_rebuild: boolean
        }
        Returns: {
          ambiente: string
          cash_register_id: string | null
          cashier_id: string | null
          clave_numerica: string | null
          codigo_actividad: string | null
          comprobante_original_id: string | null
          consecutivo: string
          consecutivo_gti: string | null
          created_at: string
          created_by: string | null
          descuento_total: number
          doc_type: string | null
          estado: string
          fecha_emision: string
          fiscal_input: Json | null
          gti_codigo: string | null
          gti_detalle: string | null
          gti_error: string | null
          gti_estado: string | null
          gti_fecha: string | null
          gti_id_documento: string | null
          gti_num_carga: string | null
          gti_num_cuenta: string | null
          gti_num_doc: string | null
          gti_num_interno: string | null
          gti_respuesta: Json | null
          gti_sucursal: number | null
          gti_terminal: number | null
          hacienda_consultado_at: string | null
          hacienda_estado: string | null
          hacienda_mensaje: string | null
          hacienda_respuesta: Json | null
          id: string
          idempotency_key: string
          impuesto_total: number
          intentos: number
          invoice_id: string | null
          is_integration_test: boolean
          issued_at: string | null
          lock_token: string | null
          locked_at: string | null
          locked_by: string | null
          moneda: string
          needs_admin_review: boolean
          numero_factura_interno: string
          original_emission_at: string | null
          payload_solicitud: Json | null
          pdf_url: string | null
          proximo_intento_at: string | null
          receptor_correo: string | null
          receptor_identificacion: string | null
          receptor_nombre: string | null
          receptor_tipo_id: string | null
          referencia: Json | null
          request_fiscal: Json | null
          request_fiscal_at: string | null
          status: string
          subtotal: number
          supermarket_id: string | null
          tipo_cambio: number | null
          tipo_comprobante: string
          total: number
          ultimo_intento_at: string | null
          updated_at: string
          xml_firmado: string | null
          xml_respuesta: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "comprobantes_electronicos"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      gti_tarifa_pct: { Args: { _codigo_tarifa: number }; Returns: number }
      gti_test_create: {
        Args: {
          p_actor: string
          p_cash_register_id: string
          p_document_type: string
          p_items: Json
          p_receptor: Json
          p_request_id: string
        }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      pos_context: { Args: Record<PropertyKey, never>; Returns: Json }
      pos_create_credit_note: {
        Args: { p_original_id: string; p_reason: string }
        Returns: Json
      }
      pos_create_sale: {
        Args: {
          p_cash_register_id?: string
          p_document_type?: string
          p_items: Json
          p_payments: Json
          p_receptor?: Json
          p_request_id: string
        }
        Returns: Json
      }
      pos_dashboard_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      pos_my_receipts: {
        Args: { p_limit?: number }
        Returns: {
          consecutivo: string
          created_at: string
          document_type: string
          fiscal_state: string
          invoice_id: string
          invoice_number: string
          invoice_status: string
          total: number
        }[]
      }
      pos_products: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          fiscal_ready: boolean
          id: string
          name: string
          price: number
          stock: number
          tax_rate: number
          unit: string
        }[]
      }
      pos_report_summary: { Args: { p_since: string }; Returns: Json }
    }
    Enums: {
      app_role: "admin" | "cashier" | "inventory" | "accountant"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "cashier", "inventory", "accountant"],
    },
  },
} as const
